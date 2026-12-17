/**
 * Gera DOCX técnico/comercial a partir do bid E2E calibrado (RFP+planilha).
 * npx tsx --env-file=.env.local scripts/gerar-docs-e2e-unimed.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  extrairItensSalvos,
  normalizarItem,
  type ItemUniversal,
} from "../lib/dimensionamento";
import { carregarInsumosBid } from "../lib/aplicar-insumos-bid";
import { montarRascunhoProposta } from "../lib/montar-proposta-do-bid";

const ROOT = path.resolve(
  "docs/seguro-agente/bids/unimed-seguranca"
);
const OUT_CALIBRADO = path.join(ROOT, "_e2e-ia-rfp-planilha");
const OUT_LEGACY = path.join(ROOT, "_e2e-bidmaster");
const TENANT_ID = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const ALVO_SEGURO = 1_273_906.59;

function lerBidId(): { bidId: string; outDir: string; fonte: string } {
  const comercialPath = path.join(OUT_CALIBRADO, "comparacao-comercial.json");
  if (fs.existsSync(comercialPath)) {
    const cmp = JSON.parse(fs.readFileSync(comercialPath, "utf8")) as {
      bid_id: string;
    };
    return {
      bidId: cmp.bid_id,
      outDir: OUT_CALIBRADO,
      fonte: "comparacao-comercial.json",
    };
  }
  const legacyPath = path.join(OUT_LEGACY, "comparacao.json");
  const cmp = JSON.parse(fs.readFileSync(legacyPath, "utf8")) as {
    bid_id: string;
  };
  return {
    bidId: cmp.bid_id,
    outDir: OUT_LEGACY,
    fonte: "comparacao.json (legacy)",
  };
}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

function brl(n: number) {
  return n.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

async function main() {
  const { bidId, outDir, fonte } = lerBidId();
  fs.mkdirSync(outDir, { recursive: true });

  const { data: bid } = await supabase
    .from("bids")
    .select("id, title, estimated_value")
    .eq("id", bidId)
    .single();
  const { data: dim } = await supabase
    .from("edital_dimensionamentos")
    .select("*")
    .eq("edital_id", bidId)
    .maybeSingle();

  const itens: ItemUniversal[] = extrairItensSalvos(dim?.itens).map(
    normalizarItem
  );
  const nested =
    dim?.itens && !Array.isArray(dim.itens)
      ? (dim.itens as {
          resumo_escopo?: string;
          formacao_comercial?: unknown;
        })
      : null;
  const insumos = await carregarInsumosBid(supabase, TENANT_ID, bidId);
  const draft = montarRascunhoProposta({
    cliente: "Unimed Fortaleza",
    objeto: bid?.title || "Segurança Patrimonial",
    itens,
    resumoEscopo: dim?.resumo_escopo || nested?.resumo_escopo,
    premissas: [
      "Engenharia reversa do dossiê Seguro Unimed Segurança 2026",
      "CCT CE confirmada no bid_pricing_params",
      "Formação comercial por dentro + add-ons (reserva/equip/escopo)",
      `Comparar valor comercial com RESUMO FINAL (${brl(ALVO_SEGURO)})`,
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
            text: "Proposta Técnica — BidMaster E2E",
            heading: HL.HEADING_1,
          }),
          new Par(`Cliente: ${draft.tecnica.cliente}`),
          new Par(`Objeto: ${draft.tecnica.objeto}`),
          new Par(
            `UF: ${draft.tecnica.uf || "-"} | CCT: ${draft.tecnica.cct || "-"}`
          ),
          new Par({ text: "Resumo do escopo", heading: HL.HEADING_2 }),
          new Par(draft.tecnica.resumoEscopo || "-"),
          new Par({ text: "Funções", heading: HL.HEADING_2 }),
          ...draft.tecnica.funcoes.map(
            (f) =>
              new Par(
                `- ${f.nome} | postos=${f.postos ?? "-"} | escala=${f.escala ?? "-"}`
              )
          ),
          new Par({ text: "Premissas", heading: HL.HEADING_2 }),
          ...draft.tecnica.premissas.map((p) => new Par(`- ${p}`)),
          ...(draft.tecnica.alertas.length
            ? [
                new Par({ text: "Alertas", heading: HL.HEADING_2 }),
                ...draft.tecnica.alertas.map((a) => new Par(`- ${a}`)),
              ]
            : []),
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
  fs.writeFileSync(path.join(outDir, "proposta-tecnica-bidmaster.docx"), tecBuf);
  fs.writeFileSync(
    path.join(outDir, "proposta-comercial-bidmaster.docx"),
    comBuf
  );

  const tecnicaTxt = [
    "Proposta Técnica — BidMaster E2E",
    `Cliente: ${draft.tecnica.cliente}`,
    `Objeto: ${draft.tecnica.objeto}`,
    `UF: ${draft.tecnica.uf || "-"} | CCT: ${draft.tecnica.cct || "-"}`,
    "",
    "Funções:",
    ...draft.tecnica.funcoes.map(
      (f) =>
        `- ${f.nome} | postos=${f.postos ?? "-"} | escala=${f.escala ?? "-"}`
    ),
    "",
    "Premissas:",
    ...draft.tecnica.premissas.map((p) => `- ${p}`),
    "",
    "Alertas:",
    ...(draft.tecnica.alertas.length
      ? draft.tecnica.alertas.map((a) => `- ${a}`)
      : ["- (nenhum)"]),
  ].join("\n");

  const delta = draft.valorMensal - ALVO_SEGURO;
  const deltaPct = ((delta / ALVO_SEGURO) * 100).toFixed(2) + "%";

  const comercialTxt = [
    "Proposta Comercial — BidMaster E2E",
    `Cliente: ${draft.comercial.cliente}`,
    `Objeto: ${draft.comercial.objeto}`,
    `Valor mensal: ${brl(draft.valorMensal)}`,
    `Valor global 12m: ${brl(draft.valorGlobal)}`,
    `Alvo Seguro RESUMO: ${brl(ALVO_SEGURO)}`,
    `Delta: ${brl(delta)} (${deltaPct})`,
    "",
    `Custo MO: ${brl(draft.formacao.custo_total_mensal)}`,
    `Por dentro: ${brl(draft.formacao.preco_final_mensal)}`,
    `Add-ons: ${brl(draft.formacao.addons_mensal ?? 0)}`,
    "",
    "Quadro (amostra até 80 linhas):",
    ...draft.quadroValores.slice(0, 80).map(
      (q) =>
        `- ${q.descricao} | qtd=${q.quantidade ?? "-"} | ${
          q.custoMensal != null ? brl(q.custoMensal) : "-"
        }`
    ),
  ].join("\n");

  fs.writeFileSync(
    path.join(outDir, "proposta-tecnica-rascunho.txt"),
    tecnicaTxt,
    "utf8"
  );
  fs.writeFileSync(
    path.join(outDir, "proposta-comercial-rascunho.txt"),
    comercialTxt,
    "utf8"
  );

  const meta = {
    bid_id: bidId,
    fonte,
    out_dir: path.relative(process.cwd(), outDir).replace(/\\/g, "/"),
    valorMensal: draft.valorMensal,
    valorGlobal12m: draft.valorGlobal,
    pricingStatus: draft.pricingStatus,
    formacao: draft.formacao,
    vs_seguro: {
      comercial_alvo: ALVO_SEGURO,
      comercial_proposta: draft.valorMensal,
      delta: Math.round(delta * 100) / 100,
      delta_pct: deltaPct,
    },
    dim_valor_total_estimado:
      dim?.valor_total_estimado == null
        ? null
        : Number(dim.valor_total_estimado),
    alertas: draft.tecnica.alertas,
    funcoes: draft.tecnica.funcoes.length,
    quadro: draft.quadroValores.length,
    proposta_url: `http://localhost:3000/oportunidades/${bidId}/proposta`,
    docs: [
      "proposta-tecnica-bidmaster.docx",
      "proposta-comercial-bidmaster.docx",
      "proposta-tecnica-rascunho.txt",
      "proposta-comercial-rascunho.txt",
    ],
  };
  fs.writeFileSync(
    path.join(outDir, "proposta-meta.json"),
    JSON.stringify(meta, null, 2),
    "utf8"
  );
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
