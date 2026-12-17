/**
 * Smoke E2E produção-like:
 * volumetria confirmada ? planilha aberta ? proposta (vs RESUMO Seguro)
 *
 * npx tsx --env-file=.env.local scripts/smoke-unimed-volumetria-proposta.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { parsePlanilhaAbertaBuffer } from "../lib/parse-planilha-aberta";
import { carregarInsumosBid } from "../lib/aplicar-insumos-bid";
import {
  montarPlanilhaAbertaDoBid,
  mesclarPlanilhaAbertaGerada,
  PLANILHA_ABERTA_LAYOUT_VERSION,
} from "../lib/gerar-planilha-aberta";
import {
  montarLinhasVolumetria,
  type LinhaVolumetria,
} from "../lib/exportVolumetria";
import { volumetriaItensDePostosSeguro } from "../lib/diff-planilha-aberta";
import {
  ADDONS_PRESET_UNIMED,
  camadaOptsFromAddons,
} from "../lib/addons-comerciais";
import {
  FORMACAO_SEGURO_DEFAULT,
  aplicarCamadaComercial,
  calcularPrecoComercialMensal,
} from "../lib/formacao-comercial";
import { montarRascunhoProposta } from "../lib/montar-proposta-do-bid";
import {
  extrairItensSalvos,
  normalizarItem,
  type ItemUniversal,
} from "../lib/dimensionamento";

const ROOT = path.resolve("docs/seguro-agente/bids/unimed-seguranca");
const OUT = path.join(ROOT, "_e2e-ia-rfp-planilha");
const SEGURO_XLSX = path.join(
  ROOT,
  "PLANILHA ABERTA",
  "PLANILHA UNIMED ABERTA FINAL - 18.09.xlsx"
);
const TENANT = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const BID_ID = "f8dbac49-731a-4940-81c6-7b8f9404833d";
const ALVO_COMERCIAL = 1_273_906.59;
const ALVO_MO = 730_655.55;

function lixo(cargo: string) {
  const c = cargo.trim();
  return !c || /^equipamentos?\s+e\s+treinamentos?$/i.test(c) || /^\d+$/.test(c);
}

function brl(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );

  // --- 1) Volumetria a partir da estrutura Seguro (sem preço) ---
  if (!fs.existsSync(SEGURO_XLSX)) {
    throw new Error(`Seguro xlsx ausente: ${SEGURO_XLSX}`);
  }
  const parsed = await parsePlanilhaAbertaBuffer(
    fs.readFileSync(SEGURO_XLSX),
    path.basename(SEGURO_XLSX)
  );
  if (!parsed.ok) throw new Error(parsed.avisos.join("; "));
  const posts = parsed.posts.filter((p) => !lixo(p.cargo));
  const itensVol = volumetriaItensDePostosSeguro(posts);
  const linhas: LinhaVolumetria[] = montarLinhasVolumetria({
    bidId: BID_ID,
    itens: itensVol,
    params: null,
  });
  if (linhas.length === 0) throw new Error("Volumetria vazia.");

  const { error: volErr } = await supabase.from("bid_volumetria").upsert(
    {
      bid_id: BID_ID,
      tenant_id: TENANT,
      status: "confirmed",
      linhas,
      source: "import",
      notes: "Smoke E2E: estrutura Seguro sem montante; confirmada automaticamente.",
      confirmed_at: new Date().toISOString(),
      confirmed_by: null,
    },
    { onConflict: "bid_id" }
  );
  if (volErr) throw new Error(`bid_volumetria: ${volErr.message}`);

  // --- 2) Planilha aberta (motor + CCT do banco) ---
  const insumos = await carregarInsumosBid(supabase, TENANT, BID_ID);
  if (!insumos.params?.cct_id) throw new Error("Bid sem cct_id.");
  const { data: cct, error: cctErr } = await supabase
    .from("collective_agreements")
    .select("id,name,piso_mensal,encargos,beneficios,notes,regras_composicao")
    .eq("id", insumos.params.cct_id)
    .eq("tenant_id", TENANT)
    .maybeSingle();
  if (cctErr || !cct) throw new Error(cctErr?.message || "CCT null");

  const resultado = montarPlanilhaAbertaDoBid({
    bidId: BID_ID,
    titulo: "Smoke Unimed — volumetria confirmada",
    cliente: "Unimed Fortaleza",
    itens: itensVol,
    insumos,
    cct,
    linhasVolumetria: linhas,
  });
  if (resultado.posts.length === 0) {
    throw new Error(`Sem posts: ${resultado.avisos.join("; ")}`);
  }

  const addonsRaw = insumos.params?.addons_comerciais;
  const addonsHas =
    !!addonsRaw &&
    Object.values(addonsRaw).some((v) =>
      Array.isArray(v) ? v.length > 0 : v != null && Number(v) !== 0
    );
  const comercialOpts = camadaOptsFromAddons(
    addonsHas ? addonsRaw! : ADDONS_PRESET_UNIMED,
    {
      despesas_adm_pct:
        insumos.params?.despesas_adm_pct ??
        FORMACAO_SEGURO_DEFAULT.despesas_adm_pct,
      impostos_pct:
        insumos.params?.impostos_pct ?? FORMACAO_SEGURO_DEFAULT.impostos_pct,
      lucro_pct:
        insumos.params?.lucro_pct ?? FORMACAO_SEGURO_DEFAULT.lucro_pct,
      totalPostos: resultado.totalPostos,
    }
  );

  const { data: dimAtual } = await supabase
    .from("edital_dimensionamentos")
    .select("itens")
    .eq("edital_id", BID_ID)
    .eq("tenant_id", TENANT)
    .maybeSingle();
  const itensBase: ItemUniversal[] = extrairItensSalvos(dimAtual?.itens).map(
    normalizarItem
  );
  const mesclados = mesclarPlanilhaAbertaGerada(itensBase, resultado.itens);
  const comercial = aplicarCamadaComercial(mesclados, comercialOpts);
  const formacao = calcularPrecoComercialMensal(
    comercial.itens,
    comercialOpts
  );

  const { error: dimErr } = await supabase.from("edital_dimensionamentos").upsert(
    {
      edital_id: BID_ID,
      tenant_id: TENANT,
      itens: comercial.itens,
      valor_total_estimado: formacao.preco_comercial_mensal,
      resumo_escopo:
        `Smoke E2E ${PLANILHA_ABERTA_LAYOUT_VERSION}: volumetria confirmada ? planilha aberta. ` +
        `MO ${brl(resultado.totalMontante)} · comercial ${brl(formacao.preco_comercial_mensal)}.`,
    },
    { onConflict: "edital_id" }
  );
  if (dimErr) throw new Error(`dimensionamento: ${dimErr.message}`);

  // --- 3) Proposta ---
  const { data: bid } = await supabase
    .from("bids")
    .select("id,title")
    .eq("id", BID_ID)
    .single();

  const draft = montarRascunhoProposta({
    cliente: "Unimed Fortaleza",
    objeto: bid?.title || "Segurança patrimonial Unimed",
    itens: comercial.itens,
    resumoEscopo:
      "Volumetria confirmada (estrutura pós-bid) + planilha aberta BidMaster + add-ons do bid.",
    premissas: [
      "Caminho: volumetria confirmada ? planilha aberta ? proposta",
      "Sem montante Seguro na entrada da volumetria",
      `Comparar com RESUMO Seguro ${brl(ALVO_COMERCIAL)}`,
    ],
    insumos,
    prazoMeses: 12,
  });

  const { Document: Doc, Packer: P, Paragraph: Par, HeadingLevel: HL } =
    await import("docx");
  const { gerarDocumentoPropostaBuffer } = await import(
    "../app/oportunidades/[id]/proposta/utils/exportDocx"
  );

  const tecnicaDoc = new Doc({
    sections: [
      {
        children: [
          new Par({
            text: "Proposta Técnica — BidMaster",
            heading: HL.HEADING_1,
          }),
          new Par(`Cliente: ${draft.tecnica.cliente}`),
          new Par(`Objeto: ${draft.tecnica.objeto}`),
          new Par(
            `UF: ${draft.tecnica.uf || "-"} | CCT: ${draft.tecnica.cct || "-"}`
          ),
          new Par({ text: "Escopo", heading: HL.HEADING_2 }),
          new Par(draft.tecnica.resumoEscopo || "-"),
          new Par({ text: "Funções", heading: HL.HEADING_2 }),
          ...draft.tecnica.funcoes.map(
            (f) =>
              new Par(
                `${f.nome}${f.postos != null ? ` · ${f.postos} posto(s)` : ""}${f.escala ? ` · ${f.escala}` : ""}`
              )
          ),
          new Par({ text: "Premissas", heading: HL.HEADING_2 }),
          ...draft.tecnica.premissas.map((p) => new Par(`• ${p}`)),
        ],
      },
    ],
  });

  const comBuf = await gerarDocumentoPropostaBuffer(draft.comercial, {
    quadroValores: draft.quadroValores,
    resumoPorLocal: draft.resumoPorLocal,
    addonsResumo: draft.addonsResumo,
    valorMensalSugerido: draft.valorMensal,
    valorGlobal: draft.valorGlobal,
    formacao: draft.formacao,
    uf: draft.tecnica.uf,
    cct: draft.tecnica.cct,
  });

  const tecBuf = await P.toBuffer(tecnicaDoc);
  fs.writeFileSync(path.join(OUT, "proposta-tecnica-bidmaster.docx"), tecBuf);
  fs.writeFileSync(path.join(OUT, "proposta-comercial-bidmaster.docx"), comBuf);

  const deltaMo = resultado.totalMontante - ALVO_MO;
  const deltaCom = draft.valorMensal - ALVO_COMERCIAL;
  const meta = {
    ok: true,
    fluxo: [
      "volumetria confirmada",
      "planilha aberta",
      "proposta docx",
    ],
    bid_id: BID_ID,
    volumetria: {
      status: "confirmed",
      linhas: linhas.length,
      postos: resultado.totalPostos,
    },
    planilha_aberta: {
      posts: resultado.posts.length,
      mo: resultado.totalMontante,
      mo_seguro: ALVO_MO,
      delta_mo: Math.round(deltaMo * 100) / 100,
      delta_mo_pct: `${((deltaMo / ALVO_MO) * 100).toFixed(2)}%`,
      avisos: resultado.avisos,
    },
    proposta: {
      valor_mensal: draft.valorMensal,
      valor_global_12m: draft.valorGlobal,
      formacao: draft.formacao,
      comercial_seguro: ALVO_COMERCIAL,
      delta: Math.round(deltaCom * 100) / 100,
      delta_pct: `${((deltaCom / ALVO_COMERCIAL) * 100).toFixed(2)}%`,
      url: `http://localhost:3000/oportunidades/${BID_ID}/proposta`,
      docs: [
        "proposta-tecnica-bidmaster.docx",
        "proposta-comercial-bidmaster.docx",
      ],
    },
  };

  fs.writeFileSync(
    path.join(OUT, "smoke-volumetria-proposta.json"),
    JSON.stringify(meta, null, 2),
    "utf8"
  );

  const txt = [
    "Smoke Unimed — volumetria ? planilha aberta ? proposta",
    "",
    `Volumetria: ${linhas.length} linhas confirmadas · ${resultado.totalPostos} postos`,
    `MO BidMaster: ${brl(resultado.totalMontante)} (Seguro ${brl(ALVO_MO)} · ${meta.planilha_aberta.delta_mo_pct})`,
    `Comercial proposta: ${brl(draft.valorMensal)} (Seguro ${brl(ALVO_COMERCIAL)} · ${meta.proposta.delta_pct})`,
    `Por dentro: ${brl(draft.formacao.preco_final_mensal)} + add-ons ${brl(draft.formacao.addons_mensal ?? 0)}`,
    `UI: ${meta.proposta.url}`,
    "",
  ].join("\n");
  fs.writeFileSync(
    path.join(OUT, "smoke-volumetria-proposta.md"),
    `# Smoke Unimed\n\n\`\`\`\n${txt}\`\`\`\n`,
    "utf8"
  );

  console.log(JSON.stringify(meta, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
