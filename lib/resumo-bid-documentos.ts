import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { extrairTextoDocumento, type SegmentoDocumento } from "./documentos-edital";
import type { ResumoBidDocumento } from "./resumo-bid";

const BUCKET = "editais";
const LIMITE_ARQUIVO_BYTES = 15 * 1024 * 1024;

export type ArquivoResumo = {
  id: string | null;
  nome: string;
  caminho: string;
  principal: boolean;
};

export type PacoteResumo = {
  assinatura: string;
  titulo: string;
  cliente: string | null;
  arquivos: ArquivoResumo[];
};

export type SegmentoResumo = SegmentoDocumento & {
  id: string;
  documentoId: string | null;
  nome: string;
};

function sha256(valor: Buffer | string): string {
  return createHash("sha256").update(valor).digest("hex");
}

export function assinarArquivosResumo(arquivos: ArquivoResumo[]): string {
  const arquivosCanonicos = arquivos.map(({ id, caminho, nome }) =>
    JSON.stringify([id, caminho, nome]),
  ).sort();
  return sha256(JSON.stringify(arquivosCanonicos));
}

export async function listarPacoteResumo(
  supabase: SupabaseClient,
  bidId: string,
  tenantId: string,
): Promise<PacoteResumo | null> {
  const { data: bid, error } = await supabase
    .from("bids")
    .select("id, title, file_path, client_id")
    .eq("id", bidId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (error) throw new Error("Não foi possível consultar a oportunidade.");
  if (!bid) return null;

  const { data: anexos, error: erroAnexos } = await supabase
    .from("bid_documents")
    .select("id, file_name, file_path")
    .eq("bid_id", bidId)
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (erroAnexos) throw new Error("Não foi possível consultar os anexos.");

  const arquivos: ArquivoResumo[] = [];
  if (bid.file_path) {
    const nomeDoPath = bid.file_path.split("/").pop() || "documento-principal";
    const nome = nomeDoPath.replace(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}_/i, "");
    arquivos.push({ id: null, caminho: bid.file_path, nome: nome || nomeDoPath, principal: true });
  }
  for (const anexo of anexos ?? []) {
    arquivos.push({
      id: anexo.id,
      nome: anexo.file_name,
      caminho: anexo.file_path,
      principal: false,
    });
  }

  let cliente: string | null = null;
  if (bid.client_id) {
    const { data } = await supabase
      .from("clients")
      .select("name")
      .eq("id", bid.client_id)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    cliente = data?.name ?? null;
  }

  // O upload normal sempre usa um UUID novo no caminho e rejeita sobrescrita.
  return {
    assinatura: assinarArquivosResumo(arquivos),
    titulo: bid.title ?? "Oportunidade",
    cliente,
    arquivos,
  };
}

type DocumentoCarregado = {
  documento: ResumoBidDocumento;
  segmentos: SegmentoResumo[];
};

async function carregarDocumento(
  supabase: SupabaseClient,
  arquivo: ArquivoResumo,
): Promise<DocumentoCarregado> {
  const documento: ResumoBidDocumento = {
    documentoId: arquivo.id,
    nome: arquivo.nome,
    estado: "nao_lido",
    extraidos: 0,
    analisados: 0,
    total: null,
    avisos: [],
  };

  try {
    const { data, error } = await supabase.storage.from(BUCKET).download(arquivo.caminho);
    if (error || !data) {
      documento.avisos.push("Não foi possível acessar o arquivo.");
      return { documento, segmentos: [] };
    }
    if (!data.size || data.size > LIMITE_ARQUIVO_BYTES) {
      documento.avisos.push("Arquivo vazio ou acima do limite de 15 MB.");
      return { documento, segmentos: [] };
    }

    const bytes = Buffer.from(await data.arrayBuffer());
    documento.sha256 = sha256(bytes);
    const resultado = await extrairTextoDocumento(bytes, arquivo.nome, { localizar: true });
    const localizacao = resultado.localizacao;

    if (!resultado.sucesso || !localizacao) {
      documento.avisos.push(resultado.erro ?? "Não foi possível localizar texto no arquivo.");
      return { documento, segmentos: [] };
    }

    const segmentos = localizacao.segmentos.map((segmento, indice) => ({
      ...segmento,
      id: `${arquivo.id ?? "principal"}:${indice + 1}`,
      documentoId: arquivo.id,
      nome: arquivo.nome,
    }));
    documento.extraidos = segmentos.length;
    documento.total = localizacao.total;
    documento.avisos = [...new Set(localizacao.avisos)];
    if (!segmentos.length) {
      documento.avisos.push("Nenhum segmento com texto utilizável foi encontrado.");
    } else {
      documento.estado = localizacao.parcial ? "parcial" : "completo";
    }
    return { documento, segmentos };
  } catch {
    documento.avisos.push("Não foi possível concluir a leitura do arquivo.");
    return { documento, segmentos: [] };
  }
}

export async function carregarDocumentosResumo(
  supabase: SupabaseClient,
  arquivos: ArquivoResumo[],
): Promise<DocumentoCarregado[]> {
  const documentos: DocumentoCarregado[] = [];
  for (const arquivo of arquivos) {
    documentos.push(await carregarDocumento(supabase, arquivo));
  }
  return documentos;
}
