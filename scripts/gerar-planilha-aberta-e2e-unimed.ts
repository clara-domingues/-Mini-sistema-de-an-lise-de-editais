/**
 * Gera planilha aberta BidMaster (sem Excel Seguro) e compara custo MO.
 * npx tsx --env-file=.env.local scripts/gerar-planilha-aberta-e2e-unimed.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  extrairItensSalvos,
  normalizarItem,
} from "../lib/dimensionamento";
import { carregarInsumosBid } from "../lib/aplicar-insumos-bid";
import {
  gerarXlsxPlanilhaAberta,
  mesclarPlanilhaAbertaGerada,
  montarPlanilhaAbertaDoBid,
  PLANILHA_ABERTA_LAYOUT_VERSION,
} from "../lib/gerar-planilha-aberta";
import {
  FORMACAO_SEGURO_DEFAULT,
  aplicarCamadaComercial,
  calcularPrecoComercialMensal,
} from "../lib/formacao-comercial";
import {
  ADDONS_PRESET_UNIMED,
  camadaOptsFromAddons,
} from "../lib/addons-comerciais";

const OUT = path.resolve(
  "docs/seguro-agente/bids/unimed-seguranca/_e2e-ia-rfp-planilha"
);
const TENANT_ID = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const ALVO_MO_SEGURO = 730_655.55;
const ALVO_COMERCIAL = 1_273_906.59;

const cmp = JSON.parse(
  fs.readFileSync(path.join(OUT, "comparacao-comercial.json"), "utf8")
) as { bid_id: string };

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

async function main() {
  const bidId = cmp.bid_id;
  const { data: bid } = await supabase
    .from("bids")
    .select("id, title")
    .eq("id", bidId)
    .single();
  const { data: dim } = await supabase
    .from("edital_dimensionamentos")
    .select("itens, resumo_escopo")
    .eq("edital_id", bidId)
    .maybeSingle();

  const itens = extrairItensSalvos(dim?.itens).map(normalizarItem);
  const insumos = await carregarInsumosBid(supabase, TENANT_ID, bidId);

  const cctId = insumos.params?.cct_id;
  const { data: cct } = cctId
    ? await supabase
        .from("collective_agreements")
        .select("id,name,piso_mensal,encargos,beneficios,notes,regras_composicao")
        .eq("id", cctId)
        .maybeSingle()
    : { data: null };

  const input = {
    bidId,
    titulo: bid?.title ?? null,
    cliente: "Unimed Fortaleza",
    itens,
    insumos,
    cct,
  };

  const resultado = montarPlanilhaAbertaDoBid(input);
  const buf = await gerarXlsxPlanilhaAberta({ ...input, resultado });
  fs.writeFileSync(path.join(OUT, "planilha-aberta-bidmaster.xlsx"), buf);

  const mesclados = mesclarPlanilhaAbertaGerada(itens, resultado.itens);
  const addonsRaw = insumos.params?.addons_comerciais;
  const addonsHasValue =
    !!addonsRaw &&
    Object.values(addonsRaw).some((v) =>
      Array.isArray(v) ? v.length > 0 : v != null && Number(v) !== 0
    );
  const addons = addonsHasValue ? addonsRaw! : ADDONS_PRESET_UNIMED;
  const comercialOpts = camadaOptsFromAddons(addons, {
    despesas_adm_pct:
      insumos.params?.despesas_adm_pct ??
      FORMACAO_SEGURO_DEFAULT.despesas_adm_pct,
    impostos_pct:
      insumos.params?.impostos_pct ?? FORMACAO_SEGURO_DEFAULT.impostos_pct,
    lucro_pct: insumos.params?.lucro_pct ?? FORMACAO_SEGURO_DEFAULT.lucro_pct,
    totalPostos: resultado.totalPostos,
  });
  const comercial = aplicarCamadaComercial(mesclados, comercialOpts);
  const formacao = calcularPrecoComercialMensal(comercial.itens, comercialOpts);

  const deltaMo = resultado.totalMontante - ALVO_MO_SEGURO;
  const deltaCom = formacao.preco_comercial_mensal - ALVO_COMERCIAL;

  const meta = {
    layout: PLANILHA_ABERTA_LAYOUT_VERSION,
    bid_id: bidId,
    arquivo: "planilha-aberta-bidmaster.xlsx",
    avisos: resultado.avisos,
    linhas: resultado.posts.length,
    total_postos: resultado.totalPostos,
    custo_mo_bidmaster: resultado.totalMontante,
    custo_mo_seguro: ALVO_MO_SEGURO,
    delta_mo: Math.round(deltaMo * 100) / 100,
    delta_mo_pct: `${((deltaMo / ALVO_MO_SEGURO) * 100).toFixed(2)}%`,
    formacao,
    vs_seguro_comercial: {
      alvo: ALVO_COMERCIAL,
      bidmaster: formacao.preco_comercial_mensal,
      delta: Math.round(deltaCom * 100) / 100,
      delta_pct: `${((deltaCom / ALVO_COMERCIAL) * 100).toFixed(2)}%`,
    },
    amostra: resultado.posts.slice(0, 5).map((p) => ({
      cargo: p.cargo,
      local: p.local,
      qtd: p.qtdPostos,
      efetivo: p.efetivoPorPosto,
      base: p.salarioBase,
      montante: p.montante,
      piso: p.pisoOrigem,
    })),
  };

  fs.writeFileSync(
    path.join(OUT, "planilha-aberta-meta.json"),
    JSON.stringify(meta, null, 2),
    "utf8"
  );
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
