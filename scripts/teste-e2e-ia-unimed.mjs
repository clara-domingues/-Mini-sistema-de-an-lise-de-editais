/**
 * Novo teste E2E com IA (fluxo comercial real):
 * 1) Bid limpo só com RFP (+ RFI se existir)
 * 2) Extract pricing params via lib/OpenAI
 * 3) Dimensionamento via API autenticada
 * 4) Confirma params, gera docs, compara com ground truth Seguro
 *
 * node --env-file=.env.local scripts/teste-e2e-ia-unimed.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";

const ROOT = path.resolve("docs/seguro-agente/bids/unimed-seguranca");
const OUT = path.resolve(
  "docs/seguro-agente/bids/unimed-seguranca/_e2e-ia-bidmaster"
);
const GT = path.join(
  ROOT,
  "_ground-truth/ground-truth-unimed-seguranca.json"
);

const TENANT_ID = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const USER_ID = "3024f131-8dad-44f3-b925-f3c22cc56e5e";
const EMAIL = "vitor@parceriaconsult.com";
const PASSWORD = "123456";
const BASE = process.env.BIDMASTER_BASE_URL || "http://localhost:3000";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!URL || !ANON || !SERVICE || !process.env.OPENAI_API_KEY) {
  console.error("Faltam env: SUPABASE_* / OPENAI_API_KEY");
  process.exit(1);
}

const admin = createClient(URL, SERVICE, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const authClient = createClient(URL, ANON, {
  auth: { persistSession: false, autoRefreshToken: false },
});

fs.mkdirSync(OUT, { recursive: true });

function cookieHeaderFromSession(session) {
  const ref = new URL(URL).hostname.split(".")[0];
  const name = `sb-${ref}-auth-token`;
  // @supabase/ssr tipicamente usa base64-<json>
  const payload = Buffer.from(JSON.stringify(session), "utf8").toString(
    "base64"
  );
  const value = `base64-${payload}`;
  return `${name}=${encodeURIComponent(value)}`;
}

async function ensureCredits() {
  await admin.from("tenant_ai_credits").upsert({
    tenant_id: TENANT_ID,
    credits_balance: 100,
    updated_at: new Date().toISOString(),
  });
}

async function createCleanBid() {
  const title =
    "E2E IA — Unimed Fortaleza 2026 — Segurança Patrimonial (só RFP)";

  const { data: olds } = await admin
    .from("bids")
    .select("id")
    .eq("tenant_id", TENANT_ID)
    .eq("title", title);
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
      title,
      description:
        "Teste IA: apenas documentos de entrada do bid (RFP/RFI). Sem seed de planilha pronta.",
      client_id: client?.id || null,
      status: "analise_inicial",
      stage: "analise_inicial",
      estimated_value: null,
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
  const rfi = path.join(
    ROOT,
    "DOCUMENTOS/DOCUMENTAÇÃO - BID/RFI - UNIMED SEGURANÇA E SERVIÇOS/RFI - UNIMED FTZ 2026.xls"
  );

  async function upload(localPath, fileName, mime, principal) {
    if (!fs.existsSync(localPath)) return null;
    const buf = fs.readFileSync(localPath);
    const storagePath = `${TENANT_ID}/${bid.id}/${randomUUID()}_${fileName}`;
    let lastErr = null;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const { error: upErr } = await admin.storage
        .from("editais")
        .upload(storagePath, buf, { contentType: mime, upsert: true });
      if (!upErr) {
        lastErr = null;
        break;
      }
      lastErr = upErr;
      console.warn(`   upload tentativa ${attempt} falhou:`, upErr.message || upErr);
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
    if (lastErr) throw lastErr;
    if (principal) {
      await admin
        .from("bids")
        .update({ file_path: storagePath, pdf_url: storagePath })
        .eq("id", bid.id);
    } else {
      await admin.from("bid_documents").insert({
        bid_id: bid.id,
        tenant_id: TENANT_ID,
        file_name: fileName,
        file_path: storagePath,
        file_type: mime,
      });
    }
    return storagePath;
  }

  await upload(
    rfp,
    "RFP-01-Seguranca-Patrimonial-Unimed-2026.docx",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    true
  );
  // RFI .xls como anexo (se o reader não ler xls antigo, ok — RFP é o principal)
  if (fs.existsSync(rfi)) {
    try {
      await upload(
        rfi,
        "RFI-UNIMED-FTZ-2026.xls",
        "application/vnd.ms-excel",
        false
      );
    } catch (e) {
      console.warn("RFI upload opcional falhou:", e.message || e);
    }
  }

  return bid;
}

async function login() {
  const { data, error } = await authClient.auth.signInWithPassword({
    email: EMAIL,
    password: PASSWORD,
  });
  if (error || !data.session) throw error || new Error("login falhou");
  return data.session;
}

async function api(session, method, urlPath, body) {
  const headers = {
    Cookie: cookieHeaderFromSession(session),
    Authorization: `Bearer ${session.access_token}`,
  };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 500) };
  }
  return { status: res.status, json };
}

async function extractPricingViaLib(bidId, titulo) {
  const ts = path.resolve("scripts/_tmp-extract-pricing.ts");
  fs.writeFileSync(
    ts,
    `
import { createClient } from "@supabase/supabase-js";
import { extrairESalvarBidPricingParams } from "../lib/extrair-bid-pricing-params";
async function main() {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );
  const r = await extrairESalvarBidPricingParams(supabase, {
    tenantId: "${TENANT_ID}",
    bidId: "${bidId}",
    force: true,
    titulo: ${JSON.stringify(titulo)},
  });
  console.log(JSON.stringify(r));
}
main().catch((e) => { console.error(e); process.exit(1); });
`
  );
  const { spawnSync } = await import("node:child_process");
  const proc = spawnSync(
    "npx",
    ["tsx", "--env-file=.env.local", ts],
    { encoding: "utf8", cwd: process.cwd(), maxBuffer: 20 * 1024 * 1024 }
  );
  try {
    fs.unlinkSync(ts);
  } catch {
    /* ignore */
  }
  if (proc.status !== 0) {
    console.error(proc.stderr || proc.stdout);
    throw new Error("extract pricing failed");
  }
  const lines = (proc.stdout || "").trim().split("\n");
  const last = lines[lines.length - 1];
  return JSON.parse(last);
}

async function confirmParams(bidId) {
  const { data } = await admin
    .from("bid_pricing_params")
    .update({
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      confirmed_by: USER_ID,
      // amarra CCT CE do teste anterior se a IA não vinculou
    })
    .eq("bid_id", bidId)
    .eq("tenant_id", TENANT_ID)
    .select("*")
    .single();

  // se uf CE e sem cct, tenta vincular a CCT extraída
  if (data && !data.cct_id) {
    const { data: cct } = await admin
      .from("collective_agreements")
      .select("id")
      .eq("tenant_id", TENANT_ID)
      .ilike("name", "%Unimed Segurança%")
      .maybeSingle();
    if (cct?.id) {
      await admin
        .from("bid_pricing_params")
        .update({ cct_id: cct.id, source: "merged" })
        .eq("id", data.id);
    }
  }
  return data;
}

async function gerarDocs(bidId) {
  const { data: dim } = await admin
    .from("edital_dimensionamentos")
    .select("*")
    .eq("edital_id", bidId)
    .maybeSingle();
  const { data: params } = await admin
    .from("bid_pricing_params")
    .select("*")
    .eq("bid_id", bidId)
    .maybeSingle();

  const itens = Array.isArray(dim?.itens) ? dim.itens : [];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("DIMENSIONAMENTO_IA");
  ws.addRow([
    "grupo",
    "item",
    "funcao",
    "qtd",
    "preco_unit",
    "periodicidade",
    "obs",
  ]);
  for (const it of itens) {
    ws.addRow([
      it.grupo,
      it.item || it.nome,
      it.funcao,
      it.quantidade,
      it.preco_unitario ?? it.preco_unitario_estimado,
      it.periodicidade,
      it.observacoes,
    ]);
  }
  const xlsxPath = path.join(OUT, "dimensionamento-ia.xlsx");
  await wb.xlsx.writeFile(xlsxPath);

  const resumo = [
    `Bid: ${bidId}`,
    `Itens IA: ${itens.length}`,
    `Valor estimado dim: ${dim?.valor_total_estimado ?? "-"}`,
    `Params status: ${params?.status}`,
    `UF: ${params?.uf} CCT: ${params?.cct_id}`,
    `Piso: ${params?.piso_mensal}`,
    `Funções params: ${JSON.stringify(params?.funcoes || []).slice(0, 500)}`,
    `Escopo: ${dim?.resumo_escopo || ""}`,
  ].join("\n");
  fs.writeFileSync(path.join(OUT, "resumo-ia.txt"), resumo, "utf8");

  return { itensCount: itens.length, dim, params, xlsxPath };
}

function comparar(gt, ia) {
  const comercialSeguro = gt?.totais?.total_comercial_seguro ?? null;
  const postosGt = gt?.totais?.postos_linhas ?? null;
  const funcoesGt = gt?.totais?.funcoes_distintas ?? null;
  const itensIa = ia.itensCount;
  const valorIa = Number(ia.dim?.valor_total_estimado) || null;

  return {
    ground_truth: {
      postos_linhas: postosGt,
      funcoes_distintas: funcoesGt,
      comercial_seguro: comercialSeguro,
      montante_custo: gt?.totais?.montante_custo_planilha_aberta,
    },
    ia: {
      itens: itensIa,
      valor_total_estimado: valorIa,
      uf: ia.params?.uf,
      piso: ia.params?.piso_mensal,
      funcoes_params: Array.isArray(ia.params?.funcoes)
        ? ia.params.funcoes.length
        : 0,
      pricing_status: ia.params?.status,
    },
    notes: [
      "Este teste parte só do RFP/RFI — a IA não viu a planilha aberta/RESUMO.",
      "Espera-se escopo/funções parciais; quantidades explícitas só se estiverem no RFP.",
      "Comparar cobertura qualitativa (funções/UF/CCT) e depois enriquecer com levantamento.",
    ],
  };
}

async function main() {
  console.log("0) créditos...");
  await ensureCredits();

  console.log("1) bid limpo + RFP...");
  const bid = await createCleanBid();
  console.log("   bid=", bid.id);

  console.log("2) login...");
  const session = await login();

  console.log("3) extract pricing params (OpenAI)...");
  const pricing = await extractPricingViaLib(bid.id, bid.title);
  fs.writeFileSync(
    path.join(OUT, "pricing-extract.json"),
    JSON.stringify(pricing, null, 2),
    "utf8"
  );
  console.log("   pricing ok=", pricing.ok, pricing.error || "");

  console.log("4) dimensionamento IA via API...");
  let dimRes = await api(session, "POST", "/api/chat-edital/dimensionamento", {
    editalId: bid.id,
    force: true,
  });
  fs.writeFileSync(
    path.join(OUT, "dimensionamento-api.json"),
    JSON.stringify(dimRes, null, 2),
    "utf8"
  );
  console.log("   dim status=", dimRes.status, dimRes.json?.success, dimRes.json?.error || "");

  // se cookie falhar, tenta de novo só com bearer em rota — se ainda 401, reporta
  if (dimRes.status === 401 || dimRes.json?.error?.includes?.("Sessão")) {
    console.log("   retry cookie alternativo...");
    const ref = new URL(URL).hostname.split(".")[0];
    const alt = `${`sb-${ref}-auth-token`}=${encodeURIComponent(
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
        Cookie: alt,
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ editalId: bid.id, force: true }),
    });
    const json = await res.json().catch(() => ({}));
    dimRes = { status: res.status, json };
    fs.writeFileSync(
      path.join(OUT, "dimensionamento-api-retry.json"),
      JSON.stringify(dimRes, null, 2),
      "utf8"
    );
    console.log("   retry=", dimRes.status, dimRes.json?.success, dimRes.json?.error || "");
  }

  console.log("5) confirmar params...");
  await confirmParams(bid.id);

  console.log("6) gerar docs locais + comparação...");
  const ia = await gerarDocs(bid.id);
  const gt = fs.existsSync(GT)
    ? JSON.parse(fs.readFileSync(GT, "utf8"))
    : null;
  const comparacao = {
    bid_id: bid.id,
    url: `${BASE}/oportunidades/${bid.id}`,
    proposta_url: `${BASE}/oportunidades/${bid.id}/proposta`,
    pricing_extract_ok: pricing.ok === true,
    dimensionamento_http: {
      status: dimRes.status,
      success: dimRes.json?.success === true,
      error: dimRes.json?.error || null,
      itens: dimRes.json?.dimensionamento?.itens?.length ?? ia.itensCount,
    },
    comparacao: comparar(gt, ia),
    arquivos: fs.readdirSync(OUT).filter((f) => !f.startsWith("_")),
  };
  fs.writeFileSync(
    path.join(OUT, "comparacao-ia.json"),
    JSON.stringify(comparacao, null, 2),
    "utf8"
  );

  // atualiza status do bid
  await admin
    .from("bids")
    .update({ status: "dimensionamento", stage: "dimensionamento" })
    .eq("id", bid.id);

  console.log("\n=== E2E IA ===");
  console.log(JSON.stringify(comparacao, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
