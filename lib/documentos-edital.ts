
import { extractText, getDocumentProxy, inspectPages } from "unpdf";
import mammoth from "mammoth";
import ExcelJS from "exceljs";

export type FormatoDocumento = "pdf" | "docx" | "doc" | "xlsx" | "xls";

export type SegmentoDocumento = {
  localizador: string;
  texto: string;
  pagina?: number;
};

type LocalizacaoDocumento = {
  segmentos: SegmentoDocumento[];
  total: number | null;
  parcial: boolean;
  avisos: string[];
};

export type ResultadoDocumento = {
  sucesso: boolean;
  nomeArquivo: string;
  formato: FormatoDocumento | null;
  texto: string;
  paginas: number | null;
  precisaOcr: boolean;
  aviso: string | null;
  erro: string | null;
  localizacao?: LocalizacaoDocumento;
};

const LIMITE_ARQUIVO_BYTES = 15 * 1024 * 1024;
const LIMITE_PAGINAS_PDF = 100;
const LIMITE_TEXTO_CARACTERES = 150_000;

const LIMITE_ABAS_EXCEL = 20;
const LIMITE_LINHAS_EXCEL = 5_000;
const LIMITE_CELULAS_EXCEL = 50_000;

function resultadoErro(
  nomeArquivo: string,
  erro: string,
  formato: FormatoDocumento | null = null
): ResultadoDocumento {
  return {
    sucesso: false,
    nomeArquivo,
    formato,
    texto: "",
    paginas: null,
    precisaOcr: false,
    aviso: null,
    erro,
  };
}

function limitarTexto(texto: string): {
  texto: string;
  limitado: boolean;
} {
  if (texto.length <= LIMITE_TEXTO_CARACTERES) {
    return { texto, limitado: false };
  }

  return {
    texto: texto.slice(0, LIMITE_TEXTO_CARACTERES),
    limitado: true,
  };
}

function normalizarTexto(texto: string): string {
  return texto
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function localizarSegmentos(
  segmentos: SegmentoDocumento[],
  total: number | null,
  avisos: string[],
): LocalizacaoDocumento {
  let restante = LIMITE_TEXTO_CARACTERES;
  const incluidos: SegmentoDocumento[] = [];
  for (const segmento of segmentos) {
    if (restante <= 0) break;
    if (segmento.texto.length <= restante) {
      incluidos.push(segmento);
    } else {
      incluidos.push({ ...segmento, texto: segmento.texto.slice(0, restante) });
    }
    restante -= segmento.texto.length;
  }
  if (restante < 0 || incluidos.length < segmentos.length) {
    avisos.push("O limite de texto deixou parte do conteúdo fora da extração.");
  }
  return { segmentos: incluidos, total, parcial: avisos.length > 0, avisos };
}

function localizarTextoWord(texto: string, secaoDoc?: string): SegmentoDocumento[] {
  // O leitor de DOC legado reúne quebras de linha e de parágrafo no mesmo caractere.
  const quebra = secaoDoc ? /\r?\n/ : /\r?\n(?:[ \t]*\r?\n)+/;
  return texto
    .split(quebra)
    .map((paragrafo, indice) => ({
      localizador: secaoDoc
        ? `${secaoDoc}, linha extraída ${indice + 1}`
        : `Parágrafo extraído ${indice + 1}`,
      texto: normalizarTexto(paragrafo),
    }))
    .filter((segmento) => segmento.texto.length > 0);
}

async function lerPdf(
  arquivo: Buffer,
  nomeArquivo: string,
  localizar: boolean,
): Promise<ResultadoDocumento> {
  if (arquivo.length < 5 || arquivo.toString("ascii", 0, 5) !== "%PDF-") {
    return resultadoErro(
      nomeArquivo,
      "O arquivo não possui uma assinatura válida de PDF.",
      "pdf"
    );
  }

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;

  try {
    pdf = await getDocumentProxy(new Uint8Array(arquivo), {
      maxImageSize: 16_777_216,
    });

    const totalPaginas = pdf.numPages;

    if (!totalPaginas || totalPaginas < 1) {
      return resultadoErro(
        nomeArquivo,
        "O PDF não possui páginas válidas.",
        "pdf"
      );
    }

    const quantidadePaginas = Math.min(
      totalPaginas,
      LIMITE_PAGINAS_PDF
    );

    const paginas = Array.from(
      { length: quantidadePaginas },
      (_, indice) => indice + 1
    );

    const extracao = await extractText(pdf, {
      mergePages: !localizar,
      pages: paginas,
    });

    const textoOriginal = Array.isArray(extracao.text)
      ? extracao.text.join("\n\n")
      : extracao.text;

    const textoNormalizado = normalizarTexto(textoOriginal);
    const resultado = limitarTexto(textoNormalizado);

    const precisaOcr =
      textoNormalizado.replace(/\s/g, "").length < 50;

    let aviso: string | null = null;

    if (totalPaginas > LIMITE_PAGINAS_PDF) {
      aviso = `Foram extraídas somente as primeiras ${LIMITE_PAGINAS_PDF} páginas de ${totalPaginas}.`;
    }

    if (resultado.limitado) {
      aviso = [
        aviso,
        "O texto foi limitado para proteger o processamento.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    if (precisaOcr) {
      aviso = [
        aviso,
        "O PDF possui pouco ou nenhum texto extraível. Pode ser necessário OCR.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    let localizacao: LocalizacaoDocumento | undefined;
    if (Array.isArray(extracao.text)) {
      const segmentos: SegmentoDocumento[] = [];
      const paginasSemTexto: number[] = [];
      const paginasComPoucoTexto: number[] = [];
      for (const [indice, bruto] of extracao.text.entries()) {
        const pagina = paginas[indice];
        const texto = normalizarTexto(bruto);
        if (!/\p{L}|\p{N}/u.test(texto)) {
          paginasSemTexto.push(pagina);
          continue;
        }
        if (texto.replace(/\s/g, "").length < 80) paginasComPoucoTexto.push(pagina);
        segmentos.push({ localizador: `Página ${pagina}`, pagina, texto });
      }

      const avisos = aviso ? [aviso] : [];
      if (paginasSemTexto.length > 0) {
        avisos.push(`Páginas sem texto extraível: ${paginasSemTexto.join(", ")}. Podem exigir OCR ou leitura manual.`);
      }
      if (paginasComPoucoTexto.length > 0) {
        try {
          const inspecao = await inspectPages(pdf, { pages: paginasComPoucoTexto });
          const possiveisScans = paginasComPoucoTexto.filter(
            (_, indice) => (inspecao.pages[indice]?.imageCoverage ?? 0) >= 0.45,
          );
          if (possiveisScans.length) {
            avisos.push(`Páginas em grande parte compostas por imagem e com pouco texto: ${possiveisScans.join(", ")}. Confira manualmente ou forneça PDF com texto.`);
          }
        } catch {
          avisos.push(`Não foi possível inspecionar imagens em páginas com pouco texto: ${paginasComPoucoTexto.join(", ")}.`);
        }
      }
      localizacao = localizarSegmentos(segmentos, totalPaginas, avisos);
    }

    return {
      sucesso: true,
      nomeArquivo,
      formato: "pdf",
      texto: resultado.texto,
      paginas: totalPaginas,
      precisaOcr,
      aviso,
      erro: null,
      localizacao,
    };
  } catch (error) {
    console.error(`Erro ao ler PDF ${nomeArquivo}:`, error);

    return resultadoErro(
      nomeArquivo,
      "Não foi possível extrair o texto do PDF. Verifique se o arquivo está íntegro ou protegido por senha.",
      "pdf"
    );
  } finally {
    if (pdf) {
      try {
        await pdf.cleanup();
      } catch (error) {
        console.warn(
          "Não foi possível liberar os recursos do PDF:",
          error
        );
      }
    }
  }
}

async function lerDocx(
  arquivo: Buffer,
  nomeArquivo: string,
  localizar: boolean,
): Promise<ResultadoDocumento> {
  try {
    if (
      arquivo.length < 4 ||
      arquivo[0] !== 0x50 ||
      arquivo[1] !== 0x4b
    ) {
      return resultadoErro(
        nomeArquivo,
        "O arquivo não possui uma assinatura válida de DOCX.",
        "docx"
      );
    }

    const extracao = await mammoth.extractRawText({
      buffer: arquivo,
    });

    const textoNormalizado = normalizarTexto(extracao.value);
    const resultado = limitarTexto(textoNormalizado);

    const avisos = [
      ...extracao.messages.map((mensagem) => mensagem.message),
    ];

    if (resultado.limitado) {
      avisos.push("O texto foi limitado para proteger o processamento.");
    }

    if (!resultado.texto) {
      avisos.push("Nenhum texto foi encontrado no documento.");
    }

    const paragrafos = localizar ? localizarTextoWord(extracao.value) : null;
    return {
      sucesso: true,
      nomeArquivo,
      formato: "docx",
      texto: resultado.texto,
      paginas: null,
      precisaOcr: false,
      aviso: avisos.length > 0 ? avisos.join(" ") : null,
      erro: null,
      localizacao: paragrafos
        ? localizarSegmentos(paragrafos, paragrafos.length, avisos)
        : undefined,
    };
  } catch (error) {
    console.error(`Erro ao ler DOCX ${nomeArquivo}:`, error);

    return resultadoErro(
      nomeArquivo,
      "Não foi possível extrair o texto do documento Word.",
      "docx"
    );
  }
}

function converterValorCelula(valor: unknown): string {
  if (valor === null || valor === undefined) {
    return "";
  }

  if (valor instanceof Date) {
    return valor.toISOString();
  }

  if (
    typeof valor === "string" ||
    typeof valor === "number" ||
    typeof valor === "boolean"
  ) {
    return String(valor);
  }

  if (typeof valor === "object") {
    const objeto = valor as Record<string, unknown>;

    // Células com texto formatado.
    if (Array.isArray(objeto.richText)) {
      return objeto.richText
        .map((parte) => {
          if (
            parte &&
            typeof parte === "object" &&
            "text" in parte
          ) {
            return String(
              (parte as Record<string, unknown>).text ?? ""
            );
          }

          return "";
        })
        .join("");
    }

    // Células com hiperlink.
    if (typeof objeto.text === "string") {
      return objeto.text;
    }

    // Fórmulas com resultado calculado armazenado.
    if ("result" in objeto) {
      return converterValorCelula(objeto.result);
    }

    // Fórmulas sem resultado armazenado.
    if (typeof objeto.formula === "string") {
      return `Fórmula: ${objeto.formula}`;
    }

    if (typeof objeto.error === "string") {
      return objeto.error;
    }
  }

  return "";
}

async function lerXlsx(
  arquivo: Buffer,
  nomeArquivo: string,
  localizar: boolean,
): Promise<ResultadoDocumento> {
  try {
    if (
      arquivo.length < 4 ||
      arquivo[0] !== 0x50 ||
      arquivo[1] !== 0x4b
    ) {
      return resultadoErro(
        nomeArquivo,
        "O arquivo não possui uma assinatura válida de XLSX.",
        "xlsx"
      );
    }

    const workbook = new ExcelJS.Workbook();

   await workbook.xlsx.load(
  arquivo as unknown as Parameters<typeof workbook.xlsx.load>[0]
);

    if (workbook.worksheets.length === 0) {
      return resultadoErro(
        nomeArquivo,
        "A planilha não possui abas para leitura.",
        "xlsx"
      );
    }

    const avisos: string[] = [];
    const partesTexto: string[] = [];
    const segmentos: SegmentoDocumento[] = [];

    let totalLinhas = 0;
    let totalCelulas = 0;
    let textoLimitado = false;

    const quantidadeAbas = Math.min(
      workbook.worksheets.length,
      LIMITE_ABAS_EXCEL
    );

    if (workbook.worksheets.length > LIMITE_ABAS_EXCEL) {
      avisos.push(
        `Foram lidas somente as primeiras ${LIMITE_ABAS_EXCEL} abas de ${workbook.worksheets.length}.`
      );
    }

    for (
      let indiceAba = 0;
      indiceAba < quantidadeAbas;
      indiceAba++
    ) {
      const planilha = workbook.worksheets[indiceAba];

      partesTexto.push(`\nABA: ${planilha.name}`);

      if (
        totalLinhas >= LIMITE_LINHAS_EXCEL ||
        totalCelulas >= LIMITE_CELULAS_EXCEL
      ) {
        avisos.push(
          "A leitura foi interrompida ao atingir o limite de linhas ou células."
        );
        break;
      }

      planilha.eachRow(
        { includeEmpty: false },
        (linha) => {
          if (
            totalLinhas >= LIMITE_LINHAS_EXCEL ||
            totalCelulas >= LIMITE_CELULAS_EXCEL
          ) {
            return;
          }

          totalLinhas++;

          const valores: string[] = [];
          let primeiraCelula = "";
          let ultimaCelula = "";

          linha.eachCell(
            { includeEmpty: false },
            (celula) => {
              if (totalCelulas >= LIMITE_CELULAS_EXCEL) {
                return;
              }

              totalCelulas++;

              const valor = converterValorCelula(celula.value);

              if (valor.trim()) {
                primeiraCelula ||= celula.address;
                ultimaCelula = celula.address;
                valores.push(`${celula.address}: ${valor}`);
              }
            }
          );

          if (valores.length > 0) {
            const textoLinha = valores.join(" | ");
            partesTexto.push(
              `Linha ${linha.number}: ${textoLinha}`
            );
            if (localizar) {
              segmentos.push({
                localizador: `Aba ${planilha.name}, ${primeiraCelula}${ultimaCelula !== primeiraCelula ? `:${ultimaCelula}` : ""}`,
                texto: textoLinha,
              });
            }
          }
        }
      );

      if (
        totalLinhas >= LIMITE_LINHAS_EXCEL ||
        totalCelulas >= LIMITE_CELULAS_EXCEL
      ) {
        avisos.push(
          "A leitura foi interrompida ao atingir o limite de linhas ou células."
        );
        break;
      }
    }

    const textoNormalizado = normalizarTexto(
      partesTexto.join("\n")
    );

    const resultado = limitarTexto(textoNormalizado);
    textoLimitado = resultado.limitado;

    if (textoLimitado) {
      avisos.push(
        "O texto da planilha foi limitado para proteger o processamento."
      );
    }

    if (!resultado.texto) {
      return resultadoErro(
        nomeArquivo,
        "Nenhum conteúdo textual foi encontrado na planilha.",
        "xlsx"
      );
    }

    return {
      sucesso: true,
      nomeArquivo,
      formato: "xlsx",
      texto: resultado.texto,
      paginas: null,
      precisaOcr: false,
      aviso: avisos.length > 0 ? avisos.join(" ") : null,
      erro: null,
      localizacao: localizar
        ? localizarSegmentos(segmentos, avisos.length ? null : segmentos.length, avisos)
        : undefined,
    };
  } catch (error) {
    console.error(`Erro ao ler XLSX ${nomeArquivo}:`, error);

    return resultadoErro(
      nomeArquivo,
      "Não foi possível ler a planilha. Verifique se o arquivo XLSX está íntegro e não está protegido por senha.",
      "xlsx"
    );
  }
}

export async function extrairTextoDocumento(
  arquivo: Buffer,
  nomeArquivo: string,
  opcoes?: { localizar?: boolean },
): Promise<ResultadoDocumento> {
  const extensao = nomeArquivo
    .split(".")
    .pop()
    ?.toLowerCase();

  if (!Buffer.isBuffer(arquivo) || arquivo.length === 0) {
    return resultadoErro(
      nomeArquivo,
      "O arquivo está vazio ou não é um Buffer válido."
    );
  }

  if (arquivo.length > LIMITE_ARQUIVO_BYTES) {
    return resultadoErro(
      nomeArquivo,
      "O arquivo ultrapassa o limite de 15 MB."
    );
  }

  if (extensao === "pdf") {
    return lerPdf(arquivo, nomeArquivo, opcoes?.localizar === true);
  }

  if (extensao === "docx") {
    return lerDocx(arquivo, nomeArquivo, opcoes?.localizar === true);
  }

  if (extensao === "doc") {
    return lerDoc(arquivo, nomeArquivo, opcoes?.localizar === true);
  }

  if (extensao === "xlsx") {
    return lerXlsx(arquivo, nomeArquivo, opcoes?.localizar === true);
  }

  if (extensao === "xls") {
    return lerXls(arquivo, nomeArquivo, opcoes?.localizar === true);
  }

  return resultadoErro(
    nomeArquivo,
    "Formato não suportado. Utilize PDF, DOC, DOCX, XLS ou XLSX."
  );
}

/** XLS legado (BIFF) via SheetJS — comum em RFI/volumetria Seguro. */
async function lerXls(
  arquivo: Buffer,
  nomeArquivo: string,
  localizar: boolean,
): Promise<ResultadoDocumento> {
  try {
    const XLSX = await import("xlsx");
    const workbook = XLSX.read(arquivo, {
      type: "buffer",
      cellDates: true,
      sheetStubs: true,
    });

    if (!workbook.SheetNames.length) {
      return resultadoErro(
        nomeArquivo,
        "A planilha não possui abas para leitura.",
        "xls"
      );
    }

    const avisos: string[] = [];
    const partesTexto: string[] = [];
    const segmentos: SegmentoDocumento[] = [];
    let totalCelulas = 0;
    let limiteAtingido = false;
    let textoLimitado = false;
    const abas = workbook.SheetNames.slice(0, LIMITE_ABAS_EXCEL);

    if (workbook.SheetNames.length > LIMITE_ABAS_EXCEL) {
      avisos.push(
        `Foram lidas somente as primeiras ${LIMITE_ABAS_EXCEL} abas de ${workbook.SheetNames.length}.`
      );
    }

    for (const nomeAba of abas) {
      const sheet = workbook.Sheets[nomeAba];
      if (!sheet) continue;
      if (localizar) {
        const enderecos = Object.keys(sheet)
          .filter((endereco) => /^[A-Z]+[1-9]\d*$/.test(endereco))
          .map((endereco) => ({ endereco, ...XLSX.utils.decode_cell(endereco) }))
          .sort((a, b) => a.r - b.r || a.c - b.c);
        const linhas = new Map<number, Array<{ endereco: string; texto: string }>>();

        for (const { endereco, r } of enderecos) {
          const texto = XLSX.utils.format_cell(sheet[endereco]).trim();
          if (!texto) continue;

          let linha = linhas.get(r);
          if (totalCelulas >= LIMITE_CELULAS_EXCEL ||
            (!linha && segmentos.length + linhas.size >= LIMITE_LINHAS_EXCEL)) {
            limiteAtingido = true;
            break;
          }
          if (!linha) {
            linha = [];
            linhas.set(r, linha);
          }

          linha.push({ endereco, texto });
          totalCelulas++;
        }

        for (const celulas of linhas.values()) {
          const primeiraCelula = celulas[0].endereco;
          const ultimaCelula = celulas[celulas.length - 1].endereco;
          segmentos.push({
            localizador: `Aba ${nomeAba}, ${primeiraCelula}${ultimaCelula !== primeiraCelula ? `:${ultimaCelula}` : ""}`,
            texto: celulas.map((celula) => `${celula.endereco}: ${celula.texto}`).join(" | "),
          });
        }
        if (limiteAtingido) {
          avisos.push("O limite de linhas ou células impediu a leitura completa da planilha.");
          break;
        }
        continue;
      }

      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
      if (!csv.trim()) continue;
      const linhas = csv.split(/\r?\n/).slice(0, LIMITE_LINHAS_EXCEL);
      partesTexto.push(`### Aba: ${nomeAba}\n${linhas.join("\n")}`);
      if (csv.split(/\r?\n/).length > LIMITE_LINHAS_EXCEL) {
        avisos.push(`Aba "${nomeAba}": linhas truncadas.`);
      }
    }

    const { texto, limitado } = limitarTexto(
      localizar ? segmentos.map((segmento) => segmento.texto).join("\n") : partesTexto.join("\n\n"),
    );
    if (limitado) {
      textoLimitado = true;
      avisos.push("Texto da planilha truncado pelo limite global.");
    }

    if (!texto.trim()) {
      return resultadoErro(
        nomeArquivo,
        "Não foi possível extrair texto da planilha XLS.",
        "xls"
      );
    }

    return {
      sucesso: true,
      nomeArquivo,
      formato: "xls",
      texto,
      paginas: null,
      precisaOcr: false,
      aviso: avisos.length ? avisos.join(" ") : textoLimitado ? "Texto truncado." : null,
      erro: null,
      localizacao: localizar
        ? localizarSegmentos(segmentos, avisos.length ? null : segmentos.length, avisos)
        : undefined,
    };
  } catch (e) {
    console.error("Erro ao ler XLS:", e);
    return resultadoErro(
      nomeArquivo,
      e instanceof Error
        ? `Falha ao ler XLS: ${e.message}`
        : "Falha ao ler a planilha XLS.",
      "xls"
    );
  }
}

/** DOC legado (OLE) — comum em anexos de bid. */
async function lerDoc(
  arquivo: Buffer,
  nomeArquivo: string,
  localizar: boolean,
): Promise<ResultadoDocumento> {
  try {
    type OpcoesDoc = { filterUnicode?: boolean; includeFooters?: boolean };
    type SecoesDoc = {
      getBody(opcoes?: OpcoesDoc): string;
      getHeaders(opcoes?: OpcoesDoc): string;
      getFooters(opcoes?: OpcoesDoc): string;
      getFootnotes(opcoes?: OpcoesDoc): string;
      getEndnotes(opcoes?: OpcoesDoc): string;
    };
    // @ts-expect-error A dependência não fornece tipos para sua API JavaScript.
    const WordExtractor = (await import("word-extractor")).default as new () => {
      extract(buffer: Buffer): Promise<SecoesDoc>;
    };
    const extractor = new WordExtractor();
    const extracted = await extractor.extract(arquivo);
    const opcoes = localizar ? { filterUnicode: false, includeFooters: false } : undefined;
    const secoes = [
      { nome: "Corpo", texto: extracted.getBody(opcoes) },
      { nome: "Cabeçalhos", texto: extracted.getHeaders(opcoes) },
      { nome: "Rodapés", texto: extracted.getFooters(opcoes) },
      { nome: "Notas de rodapé", texto: extracted.getFootnotes(opcoes) },
      { nome: "Notas de fim", texto: extracted.getEndnotes(opcoes) },
    ];
    const corpo = secoes
      .map((secao) => secao.texto)
      .filter((p) => typeof p === "string" && p.trim())
      .join("\n\n");

    const { texto, limitado } = limitarTexto(corpo.trim());

    if (!texto) {
      return resultadoErro(
        nomeArquivo,
        "Não foi possível extrair texto do DOC. Se falhar, converta para DOCX.",
        "doc"
      );
    }

    const avisos = limitado ? ["Texto do DOC truncado pelo limite global."] : [];
    const linhas = localizar
      ? secoes.flatMap((secao) => localizarTextoWord(secao.texto, secao.nome))
      : null;
    return {
      sucesso: true,
      nomeArquivo,
      formato: "doc",
      texto,
      paginas: null,
      precisaOcr: false,
      aviso: limitado
        ? "Texto do DOC truncado pelo limite global."
        : null,
      erro: null,
      localizacao: linhas
        ? localizarSegmentos(linhas, linhas.length, avisos)
        : undefined,
    };
  } catch (e) {
    console.error("Erro ao ler DOC:", e);
    return resultadoErro(
      nomeArquivo,
      e instanceof Error
        ? `Falha ao ler DOC: ${e.message}. Tente DOCX.`
        : "Falha ao ler o DOC. Tente converter para DOCX.",
      "doc"
    );
  }
}
