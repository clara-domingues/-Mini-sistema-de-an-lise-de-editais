import type { SupabaseClient } from "@supabase/supabase-js";
import {
  parsePlanilhaAbertaBuffer,
  type ParsePlanilhaAbertaResult,
} from "@/lib/parse-planilha-aberta";

const BUCKET = "editais";

/**
 * Baixa XLSX do bid (principal ou anexos) e tenta parse estruturado
 * no layout de planilha aberta Seguro.
 */
export async function carregarPlanilhaAbertaDoBid(
  supabase: SupabaseClient,
  bidId: string,
  tenantId: string
): Promise<ParsePlanilhaAbertaResult | null> {
  const { data: bid } = await supabase
    .from("bids")
    .select("file_path")
    .eq("id", bidId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  const { data: anexos } = await supabase
    .from("bid_documents")
    .select("file_name, file_path")
    .eq("bid_id", bidId)
    .eq("tenant_id", tenantId);

  const candidatos: Array<{ nome: string; caminho: string }> = [];

  if (bid?.file_path && /\.xlsx$/i.test(bid.file_path)) {
    candidatos.push({
      nome: bid.file_path.split("/").pop() || "principal.xlsx",
      caminho: bid.file_path,
    });
  }

  for (const a of anexos || []) {
    if (/\.xlsx$/i.test(a.file_name || a.file_path || "")) {
      candidatos.push({ nome: a.file_name, caminho: a.file_path });
    }
  }

  // Preferir nomes que parecem planilha aberta / volumetria
  candidatos.sort((a, b) => {
    const score = (n: string) =>
      /aberta|volumetr|posto|seguro|dim/i.test(n) ? 0 : 1;
    return score(a.nome) - score(b.nome);
  });

  for (const c of candidatos) {
    const { data: arquivo, error } = await supabase.storage
      .from(BUCKET)
      .download(c.caminho);
    if (error || !arquivo) continue;
    const buffer = Buffer.from(await arquivo.arrayBuffer());
    const parsed = await parsePlanilhaAbertaBuffer(buffer, c.nome);
    if (parsed.ok) return parsed;
  }

  return null;
}
