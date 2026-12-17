import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Document, Packer, Paragraph } from "docx";
import ExcelJS from "exceljs";
import { extrairTextoDocumento } from "../lib/documentos-edital";
import { parsePlanilhaAbertaBuffer } from "../lib/parse-planilha-aberta";
import { assinarArquivosResumo, type ArquivoResumo } from "../lib/resumo-bid-documentos";
import { gerarResumoBid, type ModeloResumo, type ModeloSinteseResumo } from "../lib/resumo-bid-ia";

function storageEmMemoria(arquivos: Record<string, Buffer>) {
  return {
    storage: { from: () => ({ download: async (caminho: string) => ({
      data: arquivos[caminho] ? new Blob([new Uint8Array(arquivos[caminho])]) : null,
      error: null,
    }) }) },
  } as unknown as SupabaseClient;
}

const documento = (nome: string, id: string | null): ArquivoResumo => ({ id, nome, caminho: nome, principal: !id });

async function gerar(
  arquivos: Record<string, Buffer>, docs: ArquivoResumo[], modelo: ModeloResumo, modeloSintese?: ModeloSinteseResumo,
) {
  return gerarResumoBid(storageEmMemoria(arquivos), {
    titulo: "BID de teste", cliente: null, arquivos: docs, assinatura: assinarArquivosResumo(docs),
  }, modelo, modeloSintese);
}

function word(paragrafos: string[]) {
  return Packer.toBuffer(new Document({ sections: [{ children: paragrafos.map((text) => new Paragraph(text)) }] }));
}

function pdf(textos: Array<string | null>) {
  const paginas = textos.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
  const blocos = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${paginas}] /Count ${textos.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  textos.forEach((texto, i) => {
    const stream = texto ? `BT /F1 12 Tf 40 730 Td (${texto}) Tj ET` : "q 0 0 100 100 re f Q";
    blocos.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    blocos.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let arquivo = "%PDF-1.4\n";
  const offsets = blocos.map((bloco, index) => {
    const offset = arquivo.length;
    arquivo += `${index + 1} 0 obj\n${bloco}\nendobj\n`;
    return `${String(offset).padStart(10, "0")} 00000 n \n`;
  });
  const xref = arquivo.length;
  return Buffer.from(`${arquivo}xref\n0 ${blocos.length + 1}\n0000000000 65535 f \n${offsets.join("")}trailer\n<< /Size ${blocos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, "ascii");
}

test("encontra exigência além do corte antigo e compara prazos com as duas fontes", async () => {
  const exigencia = "Apresentar atestado de capacidade técnica na habilitação.";
  const rfp = "Envio da proposta até 10/02/2027 às 16h, horário de Brasília.";
  const aditivo = "Envio da proposta até 12/02/2027 às 16h, horário de Brasília.";
  const tabela = await word([...Array.from({ length: 36 }, () => "Condições gerais aplicáveis à oportunidade. ".repeat(24)), exigencia, rfp]);
  const termo = await word([aditivo]);
  const resultado = await gerar({ "RFP.docx": tabela, "aditivo.docx": termo }, [documento("RFP.docx", null), documento("aditivo.docx", "anexo-1")], async ({ partes }) => ({
    achados: partes.flatMap(({ parteId, texto }) => {
      const datas = [rfp, aditivo].flatMap((trecho) => {
        if (!texto.includes(trecho)) return [];
        const data = trecho.match(/\d{2}\/\d{2}\/\d{4}/)![0];
        return [{ categoria: "prazo", prioridade: "critica", estado: "documentado", titulo: "Envio da proposta", descricao: `Enviar até ${data}.`, data, hora: "16h", fuso: "horário de Brasília", comparavel: { chave: "envio_proposta", escopo: "geral", valor: data }, fontes: [{ parteId, trecho }] }];
      });
      return [
        ...datas,
        ...(texto.includes(exigencia) ? [{ categoria: "requisito", prioridade: "critica", estado: "documentado", titulo: "Atestado necessário", descricao: exigencia, fontes: [{ parteId, trecho: exigencia }] }] : []),
      ];
    }),
  }));
  const requisito = resultado.achados.find((achado) => achado.titulo === "Atestado necessário");
  assert.match(requisito?.fontes[0].localizador ?? "", /37/);
  assert.equal(resultado.conflitos.length, 1);
  assert.deepEqual(new Set(resultado.conflitos[0].fontes.map((f) => f.nome)), new Set(["RFP.docx", "aditivo.docx"]));
  assert.equal(resultado.achados.find((achado) => achado.data === "2027-02-12")?.hora, "16:00");
});

test("a síntese usa achados documentados e valida referências, números e formato de cada seção", async () => {
  const envio = "Envio da proposta até 10/02/2027.";
  const aditivo = "Envio da proposta até 12/02/2027.";
  const visita = "Visita técnica em 5 de março de 2027 às 9h30.";
  const escopo = "Contratar serviços de segurança em 24 postos por R$1.200,00.";
  const exigencia = "Apresentar atestado de capacidade técnica.";
  const arquivos = { "RFP.docx": await word([envio, visita, escopo, exigencia]), "aditivo.docx": await word([aditivo]) };
  const documentos = [documento("RFP.docx", null), documento("aditivo.docx", "anexo-1")];
  const extrair: ModeloResumo = async ({ partes }) => ({
    achados: [
      { categoria: "prazo", trecho: envio, valor: "10/02/2027" },
      { categoria: "prazo", trecho: aditivo, valor: "12/02/2027" },
      { categoria: "prazo", trecho: visita, data: "5 de março de 2027", hora: "9h30" },
      { categoria: "volumetria", trecho: escopo },
      { categoria: "requisito", trecho: exigencia },
      { categoria: "requisito", trecho: "Envio da proposta" },
      { categoria: "requisito", trecho: exigencia, estado: "inferencia" },
    ].flatMap(({ categoria, trecho, valor, data, hora, estado }) => {
      const parte = partes.find(({ texto }) => texto.includes(trecho));
      if (!parte) return [];
      return [{
        categoria, estado: estado ?? "documentado", titulo: trecho, descricao: trecho,
        data, hora, comparavel: valor ? { chave: "envio_proposta", escopo: "geral", valor } : undefined,
        fontes: [{ parteId: parte.parteId, trecho }],
      }];
    }),
  });

  let chamadas = 0;
  const resultado = await gerar(arquivos, documentos, extrair, async ({ agenda, participacao, escopo }) => {
    chamadas++;
    assert.deepEqual(agenda.map(({ titulo }) => titulo), [visita]);
    assert.deepEqual(participacao.map(({ estado }) => estado), ["documentado"]);
    return {
      agenda: [
        { texto: "A visita técnica acontece em 05/03/2027 às 09:30.", achados: [agenda[0].id] },
        { texto: "A visita técnica será em 5 de abril de 2027 às 09:30.", achados: [agenda[0].id] },
      ],
      participacao: [
        { texto: "Apresente o atestado técnico.", achados: [participacao[0].id, escopo[0].id, "inventado"] },
        { texto: "Consulte <a href='https://exemplo.com.br'>o edital</a>.", achados: [participacao[0].id] },
      ],
      escopo: [
        { texto: "Estão previstos 24 dias.", achados: [escopo[0].id] },
        { texto: "O serviço de segurança abrange 24 postos por R$ 1.200,00.", achados: [escopo[0].id] },
      ],
    };
  });
  assert.equal(chamadas, 1);
  assert.equal(resultado.conflitos.length, 1);
  assert.deepEqual(resultado.sintese, {
    agenda: [{ texto: "A visita técnica acontece em 05/03/2027 às 09:30.", achados: [resultado.achados.find(({ titulo }) => titulo === visita)?.id] }],
    escopo: [{ texto: "O serviço de segurança abrange 24 postos por R$ 1.200,00.", achados: [resultado.achados.find(({ titulo }) => titulo === escopo)?.id] }],
  });

  const semSintese = await gerar(arquivos, documentos, extrair, async () => { throw new Error("Tempo limite excedido"); });
  assert.equal(semSintese.sintese, undefined);
  assert.deepEqual(semSintese.achados, resultado.achados);
  assert.deepEqual(semSintese.conflitos, resultado.conflitos);
});

test("PDF misto preserva a página citada e sinaliza a página sem texto", async () => {
  const frase = "Obrigatorio apresentar certificado para habilitacao.";
  const resultado = await gerar({ "misto.pdf": pdf([frase, null]) }, [documento("misto.pdf", null)], async ({ partes }) => ({
    achados: partes.flatMap(({ parteId, texto }) => texto.includes(frase) ? [
      { categoria: "requisito", prioridade: "critica", estado: "documentado", titulo: "Certificado obrigatório", descricao: frase, fontes: [{ parteId, trecho: frase }] },
      { categoria: "prazo", prioridade: "critica", estado: "documentado", titulo: "Citação inventada", descricao: "Fonte inexistente", fontes: [{ parteId, trecho: "Entregar proposta em 30/03/2027" }] },
    ] : []),
  }));
  assert.equal(resultado.estado, "parcial");
  assert.equal(resultado.documentos[0].total, 2);
  assert.equal(resultado.documentos[0].analisados, 1);
  assert.match(resultado.documentos[0].avisos.join(" "), /OCR|texto/i);
  assert.equal(resultado.achados.find((achado) => achado.titulo === "Certificado obrigatório")?.fontes[0].pagina, 1);
  assert.equal(resultado.achados.some((achado) => achado.titulo === "Citação inventada"), false);
});

test("Excel mantém as linhas reais e separa quantidades de unidades distintas", async () => {
  const planilha = new ExcelJS.Workbook();
  const aba = planilha.addWorksheet("Volumetria");
  aba.getCell("A3").value = "Unidade Norte";
  aba.getCell("B3").value = "2 postos";
  aba.getCell("A9").value = "Unidade Sul";
  aba.getCell("B9").value = "3 postos";
  const bytes = Buffer.from(await planilha.xlsx.writeBuffer());
  const resultado = await gerar({ "locais.xlsx": bytes }, [documento("locais.xlsx", "volumetria")], async ({ partes }) => ({
    achados: partes.flatMap(({ parteId, texto }) => [
      { escopo: "Unidade Norte", valor: "2 postos" },
      { escopo: "Unidade Sul", valor: "3 postos" },
    ].flatMap(({ escopo, valor }) => texto.includes(escopo) ? [{
      categoria: "volumetria", estado: "documentado", prioridade: "normal", titulo: escopo, descricao: valor,
      comparavel: { chave: "quantidade_postos", escopo, valor }, fontes: [{ parteId, trecho: texto.trim() }],
    }] : [])),
  }));
  const achados = resultado.achados.filter((a) => a.categoria === "volumetria");
  assert.equal(achados.length, 2);
  assert.match(achados.find((a) => a.titulo === "Unidade Sul")?.fontes[0].localizador ?? "", /Volumetria.*9/);
  assert.equal(resultado.conflitos.length, 0);
});

test("a planilha Unimed preserva as posições e o total de linhas do parser de referência", async (contexto) => {
  const local = "docs/seguro-agente/bids/unimed-seguranca/PLANILHA ABERTA/PLANILHA UNIMED ABERTA FINAL - 18.09.xlsx";
  let bytes: Buffer;
  try { bytes = await readFile(local); } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    contexto.skip("A planilha histórica não está neste checkout.");
    return;
  }
  const referencia = await parsePlanilhaAbertaBuffer(bytes, local);
  assert.equal(referencia.posts.length, 52);
  const leitura = await extrairTextoDocumento(bytes, local, { localizar: true });
  assert.ok(leitura.sucesso);
  assert.ok(leitura.localizacao?.segmentos.some(({ localizador }) => localizador.includes(referencia.sheetName ?? "") && /\d/.test(localizador)));
});

test("uma falha de IA não apresenta os trechos como analisados", async () => {
  const resultado = await gerar({ "RFP.docx": await word(["Objeto da oportunidade: serviço de limpeza."]) }, [documento("RFP.docx", null)], async () => {
    throw new Error("Modelo indisponível");
  });
  assert.equal(resultado.estado, "parcial");
  assert.equal(resultado.documentos[0].analisados, 0);
  assert.equal(resultado.achados.length, 0);
});

test("uma cláusula alterada recebe outro ID para reconferência humana", async () => {
  async function analisar(trecho: string) {
    return gerar({ "RFP.docx": await word([trecho]) }, [documento("RFP.docx", null)], async ({ partes }) => ({
      achados: [{ categoria: "requisito", estado: "documentado", prioridade: "critica", titulo: "Atestado obrigatório", descricao: trecho, fontes: [{ parteId: partes[0].parteId, trecho }] }],
    }));
  }
  const anterior = await analisar("Apresentar atestado de capacidade técnica emitido nos últimos 5 anos.");
  const novo = await analisar("Apresentar atestado de capacidade técnica emitido nos últimos 3 anos.");
  assert.notEqual(anterior.achados[0].id, novo.achados[0].id);
});
