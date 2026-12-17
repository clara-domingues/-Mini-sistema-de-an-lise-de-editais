import type { SupabaseClient } from "@supabase/supabase-js";
import { ChatOpenAI } from "@langchain/openai";
import { carregarContextoEdital } from "@/lib/contexto-edital";
import {
  ENCARGOS_DEFAULT,
  isLockedStatus,
  montarPromptPricingParams,
  parseExtracaoPricingIA,
  type BidPricingParams,
  type BidPricingStatus,
} from "@/lib/bid-pricing-params";

type CctRow = {
  id: string;
  name: string;
  uf: string | null;
  categoria: string | null;
  sindicato: string | null;
  piso_mensal: number | null;
  beneficios: Record<string, unknown> | null;
  encargos: Record<string, unknown> | null;
};

export type ExtrairPricingResult =
  | { ok: true; params: BidPricingParams; created: boolean; skipped: boolean }
  | { ok: false; error: string; status?: number };

export async function extrairESalvarBidPricingParams(
  supabase: SupabaseClient,
  opts: {
    tenantId: string;
    bidId: string;
    force?: boolean;
    titulo?: string;
  }
): Promise<ExtrairPricingResult> {
  const { tenantId, bidId, force = false } = opts;

  const { data: existente } = await supabase
    .from("bid_pricing_params")
    .select("*")
    .eq("bid_id", bidId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  if (existente && isLockedStatus(existente.status as BidPricingStatus) && !force) {
    return {
      ok: true,
      params: existente as BidPricingParams,
      created: false,
      skipped: true,
    };
  }

  let contexto;
  try {
    contexto = await carregarContextoEdital(supabase, bidId, tenantId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Falha ao ler documentos.";
    return { ok: false, error: msg, status: 422 };
  }

  if (!contexto.contexto.trim() || contexto.quantidadeLidos === 0) {
    return {
      ok: false,
      error: "Nenhum documento pôde ser lido para extrair parâmetros.",
      status: 422,
    };
  }

  const { data: ccts } = await supabase
    .from("collective_agreements")
    .select("id, name, uf, categoria, sindicato, piso_mensal, beneficios, encargos")
    .eq("tenant_id", tenantId)
    .eq("active", true)
    .order("name");

  const cctList = (ccts ?? []) as CctRow[];

  if (!process.env.OPENAI_API_KEY) {
    return { ok: false, error: "OPENAI_API_KEY não configurada.", status: 500 };
  }

  const model = new ChatOpenAI({
    modelName: "gpt-4o-mini",
    temperature: 0,
    openAIApiKey: process.env.OPENAI_API_KEY,
    modelKwargs: {
      response_format: { type: "json_object" },
    },
  });

  const prompt = montarPromptPricingParams(
    opts.titulo || contexto.titulo || "",
    contexto.contexto,
    cctList.map((c) => ({
      id: c.id,
      name: c.name,
      uf: c.uf,
      categoria: c.categoria,
    }))
  );

  const resposta = await model.invoke(prompt);
  const content =
    typeof resposta.content === "string"
      ? resposta.content
      : Array.isArray(resposta.content)
        ? resposta.content
            .map((part) =>
              typeof part === "string"
                ? part
                : "text" in part
                  ? String(part.text)
                  : ""
            )
            .join("")
        : String(resposta.content ?? "");

  const extracao = parseExtracaoPricingIA(content);
  if (!extracao) {
    return {
      ok: false,
      error: "A IA não retornou parâmetros estruturados válidos.",
      status: 422,
    };
  }

  let cctId =
    extracao.cct_sugerida &&
    cctList.some((c) => c.id === extracao.cct_sugerida)
      ? extracao.cct_sugerida
      : null;

  // Match heurístico se a IA não apontou id
  if (!cctId && (extracao.uf || extracao.categoria)) {
    const match = cctList.find((c) => {
      const ufOk = !extracao.uf || !c.uf || c.uf === extracao.uf;
      const catOk =
        !extracao.categoria ||
        !c.categoria ||
        c.categoria.toLocaleLowerCase("pt-BR").includes(
          extracao.categoria.toLocaleLowerCase("pt-BR")
        ) ||
        extracao.categoria
          .toLocaleLowerCase("pt-BR")
          .includes(c.categoria.toLocaleLowerCase("pt-BR"));
      return ufOk && catOk;
    });
    if (match) cctId = match.id;
  }

  const cct = cctId ? cctList.find((c) => c.id === cctId) : null;

  const payload = {
    tenant_id: tenantId,
    bid_id: bidId,
    status: "suggested" as const,
    cct_id: cctId,
    uf: extracao.uf ?? cct?.uf ?? null,
    city: extracao.city ?? null,
    categoria: extracao.categoria ?? cct?.categoria ?? null,
    sindicato: extracao.sindicato ?? cct?.sindicato ?? null,
    piso_mensal: extracao.piso_mensal ?? cct?.piso_mensal ?? null,
    beneficios:
      Object.keys(extracao.beneficios ?? {}).length > 0
        ? extracao.beneficios
        : (cct?.beneficios as Record<string, unknown>) ?? {},
    encargos:
      extracao.encargos && Object.keys(extracao.encargos).length > 0
        ? extracao.encargos
        : (cct?.encargos as Record<string, unknown>) ?? ENCARGOS_DEFAULT,
    despesas_adm_pct: extracao.despesas_adm_pct ?? null,
    impostos_pct: extracao.impostos_pct ?? null,
    lucro_pct: extracao.lucro_pct ?? null,
    funcoes: extracao.funcoes ?? [],
    evidence: extracao.evidence ?? {},
    notes: extracao.notes ?? null,
    source: cctId ? "merged" : "ia",
    extracted_at: new Date().toISOString(),
    confirmed_at: null,
    confirmed_by: null,
  };

  const { data: saved, error } = await supabase
    .from("bid_pricing_params")
    .upsert(payload, { onConflict: "bid_id" })
    .select("*")
    .single();

  if (error || !saved) {
    console.error("Erro ao salvar bid_pricing_params:", error);
    return {
      ok: false,
      error: error?.message || "Não foi possível salvar os parâmetros.",
      status: 500,
    };
  }

  // Espelha um resumo em bids.extracted_data (compatível / auditável)
  try {
    await supabase
      .from("bids")
      .update({
        extracted_data: {
          pricing_params_id: saved.id,
          status: saved.status,
          uf: saved.uf,
          city: saved.city,
          categoria: saved.categoria,
          cct_id: saved.cct_id,
          piso_mensal: saved.piso_mensal,
          extracted_at: saved.extracted_at,
        },
      })
      .eq("id", bidId)
      .eq("tenant_id", tenantId);
  } catch (err) {
    console.error("Falha ao espelhar extracted_data:", err);
  }

  return {
    ok: true,
    params: saved as BidPricingParams,
    created: !existente,
    skipped: false,
  };
}
