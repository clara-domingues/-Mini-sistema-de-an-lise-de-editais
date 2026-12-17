/**
 * E2E IA: RFP + planilha aberta (volumetria) ? extract ? dim ? comparação Seguro
 * node --env-file=.env.local scripts/teste-e2e-ia-rfp-planilha.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";

const ROOT = path.resolve("docs/seguro-agente/bids/unimed-seguranca");
const OUT = path.resolve(
  "docs/seguro-agente/bids/unimed-seguranca/_e2e-ia-rfp-planilha"
);
const GT = path.join(ROOT, "_ground-truth/ground-truth-unimed-seguranca.json");
const TENANT_ID = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const USER_ID = "3024f131-8dad-44f3-b925-f3c22cc56e5e";
const EMAIL = "vitor@parceriaconsult.com";
const PASSWORD = "123456";
const BASE = process.env.BIDMASTER_BASE_URL || "http://localhost:3000";
const TITLE =
  "E2E IA — Unimed 2026 — RFP + Planilha Aberta (volumetria)";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !ANON || !SERVICE || !process.env.OPENAI_API_KEY) {
  console.error("Env incompleto");
  process.exit(1);
}

const admin = createClient(URL, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const auth = createClient(URL, ANON, {
  auth: { persistSession: false, autoRefreshToken: false },
});

fs.mkdirSync(OUT, { recursive: true });

async function uploadWithRetry(storagePath, buf, mime) {
  let last = null;
  for (let i = 1; i <= 4; i++) {
    const { error } = await admin.storage
      .from("editais")
      .upload(storagePath, buf, { contentType: mime, upsert: true });
    if (!error) return;
    last = error;
    console.warn(`upload try ${i}:`, error.message || error);
    await new Promise((r) => setTimeout(r, 1200 * i));
  }
  throw last;
}

async function createBid() {
  const { data: olds } = await admin
    .from("bids")
    .select("id")
    .eq("tenant_id", TENANT_ID)
    .eq("title", TITLE);
  for (const o of olds || []) {
    await admin.from("bid_pricing_params").delete().eq("bid_id", o.id);
    await admin.from("edital_dimensionamentos").delete().eq("edital_id", o.id);
    await admin.from("bid_documents").delete().eq("bid_id", o.id);
    await admin.from("bids").delete().eq("id", o.id);
  }

  const { data: client } = await admin
    .from("clients")
    .select("id")
    .eq("tenant_id", TENANT_ID)
    .ilike("name", "%Unimed%Fortaleza%")
    .limit(1)
    .maybeSingle();

  const { data: bid, error } = await admin
    .from("bids")
    .insert({
      title: TITLE,
      description:
        "Entrada comercial: RFP + planilha aberta (volumetria/postos). Sem RESUMO comercial.",
      client_id: client?.id || null,
      status: "analise_inicial",
      stage: "analise_inicial",
      deadline: "2026-09-30",
      tenant_id: TENANT_ID,
      user_id: USER_ID,
      demand_type: "servico",
      portal: "RFP Unimed",
    })
    .select("id, title")
    .single();
  if (error) throw error;

  const rfp = path.join(
    ROOT,
    "DOCUMENTOS/DOCUMENTAÇÃO - BID/RFP - SEGURANÇA E SERVIÇOS/RFP - 01 - Segurança Patrimonial - Unimed Fortaleza 2026.docx"
  );
  const planilha = path.join(
    ROOT,
    "PLANILHA ABERTA/PLANILHA UNIMED ABERTA FINAL - 18.09.xlsx"
  );

  const rfpPath = `${TENANT_ID}/${bid.id}/${randomUUID()}_RFP-01-Seguranca-Patrimonial-Unimed-2026.docx`;
  await uploadWithRetry(
    rfpPath,
    fs.readFileSync(rfp),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  );
  await admin
    .from("bids")
    .update({ file_path: rfpPath, pdf_url: rfpPath })
    .eq("id", bid.id);

  const planPath = `${TENANT_ID}/${bid.id}/${randomUUID()}_PLANILHA-UNIMED-ABERTA-FINAL-18.09.xlsx`;
  await uploadWithRetry(
    planPath,
    fs.readFileSync(planilha),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  await admin.from("bid_documents").insert({
    bid_id: bid.id,
    tenant_id: TENANT_ID,
    file_name: "PLANILHA-UNIMED-ABERTA-FINAL-18.09.xlsx",
    file_path: planPath,
    file_type:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });

  return bid;
}

async function extractPricing(bidId, titulo) {
  const ts = path.resolve("scripts/_tmp-extract-pricing.ts");
  fs.writeFileSync(
    ts,
    `
import { createClient } from "@supabase/supabase-js";
import { extrairESalvarBidPricingParams } from "../lib/extrair-bid-pricing-params";
async function main() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const r = await extrairESalvarBidPricingParams(supabase, {
    tenantId: "${TENANT_ID}",
    bidId: "${bidId}",
    force: true,
    titulo: ${JSON.stringify(titulo)},
  });
  console.log(JSON.stringify(r));
}
main().catch((e)=>{ console.error(e); process.exit(1); });
`
  );
  const proc = spawnSync(
    "npx",
    ["tsx", "--env-file=.env.local", ts],
    { encoding: "utf8", cwd: process.cwd(), maxBuffer: 30 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(ts);
  } catch {}
  if (proc.status !== 0) {
    console.error(proc.stderr || proc.stdout);
    throw new Error("pricing extract failed");
  }
  const line = proc.stdout.trim().split("\n").pop();
  return JSON.parse(line);
}

async function dimensionar(bidId) {
  const { data, error } = await auth.auth.signInWithPassword({
    email: EMAIL,
    password: PASSWORD,
  });
  if (error) throw error;
  const session = data.session;
  const ref = new URL(URL).hostname.split(".")[0];
  const cookie = `sb-${ref}-auth-token=${encodeURIComponent(
    JSON.stringify({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at,
      expires_in: session.expires_in,
      token_type: session.token_type,
      user: session.user,
    })
  )}`;

  const res = await fetch(`${BASE}/api/chat-edital/dimensionamento`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookie,
      Authorization: `Bearer ${session.access_token}`,
    },
    body: JSON.stringify({ editalId: bidId, force: true }),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function main() {
  await admin.from("tenant_ai_credits").upsert({
    tenant_id: TENANT_ID,
    credits_balance: 100,
    updated_at: new Date().toISOString(),
  });

  console.log("1) bid RFP + planilha aberta...");
  const bid = await createBid();
  console.log("   ", bid.id);

  console.log("2) pricing extract...");
  const pricing = await extractPricing(bid.id, bid.title);
  fs.writeFileSync(
    path.join(OUT, "pricing-extract.json"),
    JSON.stringify(pricing, null, 2)
  );
  console.log("   ok=", pricing.ok, pricing.error || "");

  console.log("3) dimensionamento IA...");
  const dimRes = await dimensionar(bid.id);
  fs.writeFileSync(
    path.join(OUT, "dimensionamento-api.json"),
    JSON.stringify(dimRes, null, 2)
  );
  console.log(
    "   http=",
    dimRes.status,
    "success=",
    dimRes.json?.success,
    "itens=",
    dimRes.json?.dimensionamento?.itens?.length,
    dimRes.json?.error || ""
  );

  await admin
    .from("bid_pricing_params")
    .update({
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      confirmed_by: USER_ID,
    })
    .eq("bid_id", bid.id);
  await admin
    .from("bids")
    .update({ status: "dimensionamento", stage: "dimensionamento" })
    .eq("id", bid.id);

  const itens = dimRes.json?.dimensionamento?.itens || [];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("DIM_IA");
  ws.addRow([
    "grupo",
    "item",
    "funcao",
    "qtd",
    "preco",
    "periodicidade",
    "origem",
  ]);
  let soma = 0;
  for (const it of itens) {
    const q = Number(it.quantidade) || 0;
    const p = Number(it.preco_unitario ?? it.preco_unitario_estimado) || 0;
    if (it.periodicidade === "MENSAL" || !it.periodicidade) soma += q * p;
    ws.addRow([
      it.grupo,
      it.item || it.nome,
      it.funcao,
      it.quantidade,
      it.preco_unitario ?? it.preco_unitario_estimado,
      it.periodicidade,
      it.origem,
    ]);
  }
  await wb.xlsx.writeFile(path.join(OUT, "dimensionamento-ia.xlsx"));

  const gt = JSON.parse(fs.readFileSync(GT, "utf8"));
  const valorIa =
    dimRes.json?.dimensionamento?.valor_total_estimado ??
    dimRes.json?.dimensionamento?.totais?.estimado ??
    soma;
  const moComQtd = itens.filter(
    (i) =>
      String(i.grupo || "").toUpperCase() === "MAO_DE_OBRA" &&
      i.quantidade != null &&
      Number(i.quantidade) > 0
  );

  const comparacao = {
    bid_id: bid.id,
    url: `${BASE}/oportunidades/${bid.id}`,
    proposta_url: `${BASE}/oportunidades/${bid.id}/proposta`,
    fluxo: "RFP + planilha aberta",
    docs_lidos: dimRes.json?.documentos,
    pricing: {
      ok: pricing.ok === true,
      uf: pricing.params?.uf,
      piso: pricing.params?.piso_mensal,
      funcoes: pricing.params?.funcoes?.length,
    },
    ia: {
      itens: itens.length,
      valor_estimado: valorIa,
      soma_mensal_calc: soma,
      mo_com_quantidade: moComQtd.length,
      pendentes: dimRes.json?.dimensionamento?.totais?.pendentes,
    },
    ground_truth: gt.totais,
    deltas: {
      valor_ia_vs_custo_seguro:
        Number(valorIa) - Number(gt.totais.montante_custo_planilha_aberta),
      valor_ia_vs_comercial_seguro:
        Number(valorIa) - Number(gt.totais.total_comercial_seguro),
      cobertura_postos_linhas: `${moComQtd.length}/${gt.totais.postos_linhas}`,
    },
  };
  fs.writeFileSync(
    path.join(OUT, "comparacao-ia.json"),
    JSON.stringify(comparacao, null, 2)
  );
  console.log("\n=== RESULTADO ===");
  console.log(JSON.stringify(comparacao, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
