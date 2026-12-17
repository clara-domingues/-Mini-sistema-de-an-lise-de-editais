
import type { SupabaseClient } from "@supabase/supabase-js";
import { extrairTextoDocumento } from "@/lib/documentos-edital";

const BUCKET = "editais";
const LIMITE_TEXTO_TOTAL = 300_000;
const LIMITE_ARQUIVO_BYTES = 15 * 1024 * 1024;

type DocumentoParaLeitura = {
  nome: string;
  caminho: string;
  principal: boolean;
};

export type ContextoEdital = {
  editalId: string;
  titulo: string;
  contexto: string;
  avisos: string[];
  quantidadeDocumentos: number;
  quantidadeLidos: number;
};

export async function carregarContextoEdital(
  supabase: SupabaseClient,
  editalId: string,
  tenantId: string
): Promise<ContextoEdital> {
  if (!editalId || !tenantId) {
    throw new Error("Identificação do edital ou da empresa inválida.");
  }

  const { data: edital, error: erroEdital } = await supabase
    .from("bids")
    .select("id, title, description, file_path")
    .eq("id", editalId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (erroEdital) {
    console.error("Erro ao buscar edital:", erroEdital);
    throw new Error("Não foi possível consultar os dados do edital.");
  }

  if (!edital) {
    throw new Error("Edital não encontrado ou sem permissão de acesso.");
  }

  const { data: anexos, error: erroAnexos } = await supabase
    .from("bid_documents")
    .select("file_name, file_path, file_type")
    .eq("bid_id", editalId)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: true });

  if (erroAnexos) {
    console.error("Erro ao consultar anexos:", erroAnexos);
    throw new Error("Não foi possível consultar os anexos do edital.");
  }

  const documentos: DocumentoParaLeitura[] = [];

  if (edital.file_path) {
    const nomeDoPath = edital.file_path.split("/").pop() || "documento-principal";
    // Remove UUID_ prefix comum do upload: <uuid>_NomeReal.ext
    const nomeLimpo = nomeDoPath.replace(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_/i,
      ""
    );
    documentos.push({
      nome: nomeLimpo || nomeDoPath,
      caminho: edital.file_path,
      principal: true,
    });
  }

  for (const anexo of anexos || []) {
    documentos.push({
      nome: anexo.file_name,
      caminho: anexo.file_path,
      principal: false,
    });
  }

  const avisos: string[] = [];
  const partesContexto: string[] = [];

  if (edital.title) {
    partesContexto.push(`TÍTULO DO EDITAL:\n${edital.title}`);
  }

  if (edital.description) {
    partesContexto.push(
      `DESCRIÇÃO INFORMADA NO CADASTRO:\n${edital.description}`
    );
  }

  let caracteresUtilizados = partesContexto.join("\n\n").length;
  let quantidadeLidos = 0;
  let quantidadeComTexto = 0;

  for (const documento of documentos) {
    const restante =
      LIMITE_TEXTO_TOTAL - caracteresUtilizados;

    if (restante <= 0) {
      avisos.push(
        `O limite total de contexto foi atingido. O arquivo ${documento.nome} não foi processado.`
      );
      continue;
    }

    try {
      const { data: arquivo, error: erroDownload } =
        await supabase.storage
          .from(BUCKET)
          .download(documento.caminho);

      if (erroDownload || !arquivo) {
        avisos.push(
          `Não foi possível baixar ${documento.nome} do armazenamento.`
        );
        continue;
      }

      if (
        arquivo.size === 0 ||
        arquivo.size > LIMITE_ARQUIVO_BYTES
      ) {
        avisos.push(
          `${documento.nome}: arquivo vazio ou acima do limite de 15 MB.`
        );
        continue;
      }

      const buffer = Buffer.from(
        await arquivo.arrayBuffer()
      );

      const resultado = await extrairTextoDocumento(
        buffer,
        documento.nome
      );

      if (!resultado.sucesso) {
        avisos.push(
          `${documento.nome}: ${
            resultado.erro || "Falha na leitura."
          }`
        );
        continue;
      }

      if (resultado.aviso) {
        avisos.push(
          `${documento.nome}: ${resultado.aviso}`
        );
      }

      if (resultado.precisaOcr) {
        avisos.push(
          `${documento.nome}: o documento pode precisar de OCR. Seu conteúdo textual não será considerado completo.`
        );
      }

      const textoExtraido = resultado.texto.trim();

      if (!textoExtraido) {
        avisos.push(
          `${documento.nome}: nenhum texto foi extraído.`
        );
        continue;
      }

      quantidadeLidos++;

      const textoDisponivel = textoExtraido.slice(
        0,
        restante
      );

      if (textoDisponivel.length > 0) {
        partesContexto.push(
          `\n--- ${
            documento.principal
              ? "DOCUMENTO PRINCIPAL"
              : "ANEXO"
          }: ${documento.nome} ---\n${textoDisponivel}`
        );

        caracteresUtilizados += textoDisponivel.length;
        quantidadeComTexto++;
      }

      if (textoDisponivel.length < textoExtraido.length) {
        avisos.push(
          `${documento.nome}: parte do texto não foi incluída porque o limite total foi atingido.`
        );
      }
    } catch (error) {
      console.error(
        `Erro ao processar documento ${documento.nome}:`,
        error
      );

      avisos.push(
        `Não foi possível processar ${documento.nome}.`
      );
    }
  }

  if (documentos.length === 0) {
    avisos.push(
      "Este edital não possui PDF principal nem anexos cadastrados."
    );
  }

  if (quantidadeLidos === 0 && documentos.length > 0) {
    avisos.push(
      "Nenhum documento apresentou texto extraível. As respostas da IA não devem afirmar que os documentos foram analisados."
    );
  }

  if (quantidadeComTexto < quantidadeLidos) {
    avisos.push(
      "Alguns documentos foram lidos, mas parte do conteúdo não pôde ser incluída no contexto."
    );
  }

  return {
    editalId,
    titulo: edital.title || "Edital",
    contexto: partesContexto
      .join("\n\n")
      .slice(0, LIMITE_TEXTO_TOTAL),
    avisos,
    quantidadeDocumentos: documentos.length,
    quantidadeLidos,
  };
}
