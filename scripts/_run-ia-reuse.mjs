import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";

const BID_ID = "bc0f8f4b-4107-4c8f-9d1f-bb8cfe583e07";
const TENANT_ID = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const USER_ID = "3024f131-8dad-44f3-b925-f3c22cc56e5e";
const EMAIL = "vitor@parceriaconsult.com";
const PASSWORD = "123456";
const BASE = "http://localhost:3000";
const OUT = path.resolve("docs/seguro-agente/bids/unimed-seguranca/_e2e-ia-bidmaster");
const GT = path.resolve("docs/seguro-agente/bids/unimed-seguranca/_ground-truth/ground-truth-unimed-seguranca.json");
fs.mkdirSync(OUT, { recursive: true });

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
const authClient = createClient(URL, ANON, { auth: { persistSession: false } });

await admin.from("tenant_ai_credits").upsert({ tenant_id: TENANT_ID, credits_balance: 100, updated_at: new Date().toISOString() });

console.log("1) pricing extract...");
const ts = "scripts/_tmp-extract-pricing.ts";
fs.writeFileSync(ts, `
import { createClient } from "@supabase/supabase-js";
import { extrairESalvarBidPricingParams } from "../lib/extrair-bid-pricing-params";
async function main() {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const r = await extrairESalvarBidPricingParams(supabase, { tenantId: "${TENANT_ID}", bidId: "${BID_ID}", force: true, titulo: "E2E IA Unimed Segurança" });
  console.log(JSON.stringify(r));
}
main().catch(e=>{console.error(e);process.exit(1)});
`);
const p = spawnSync("npx", ["tsx", "--env-file=.env.local", ts], { encoding: "utf8", cwd: process.cwd(), maxBuffer: 20*1024*1024 });
if (p.status !== 0) { console.error(p.stderr||p.stdout); process.exit(1); }
const pricing = JSON.parse(p.stdout.trim().split("\n").pop());
fs.writeFileSync(path.join(OUT,"pricing-extract.json"), JSON.stringify(pricing,null,2));
console.log("pricing", pricing.ok, pricing.error||"");

console.log("2) login + dimensionamento API...");
const { data: login, error: loginErr } = await authClient.auth.signInWithPassword({ email: EMAIL, password: PASSWORD });
if (loginErr) throw loginErr;
const session = login.session;
const ref = new URL(URL).hostname.split(".")[0];
const cookie = `sb-${ref}-auth-token=${encodeURIComponent(JSON.stringify({
  access_token: session.access_token,
  refresh_token: session.refresh_token,
  expires_at: session.expires_at,
  expires_in: session.expires_in,
  token_type: session.token_type,
  user: session.user,
}))}`;

const dimRes = await fetch(`${BASE}/api/chat-edital/dimensionamento`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: cookie, Authorization: `Bearer ${session.access_token}` },
  body: JSON.stringify({ editalId: BID_ID, force: true }),
});
const dimJson = await dimRes.json().catch(()=>({}));
fs.writeFileSync(path.join(OUT,"dimensionamento-api.json"), JSON.stringify({status: dimRes.status, json: dimJson}, null, 2));
console.log("dim", dimRes.status, dimJson.success, dimJson.error||"", "itens", dimJson.dimensionamento?.itens?.length);

await admin.from("bid_pricing_params").update({ status: "confirmed", confirmed_at: new Date().toISOString(), confirmed_by: USER_ID }).eq("bid_id", BID_ID);

const { data: dim } = await admin.from("edital_dimensionamentos").select("*").eq("edital_id", BID_ID).maybeSingle();
const { data: params } = await admin.from("bid_pricing_params").select("*").eq("bid_id", BID_ID).maybeSingle();
const itens = Array.isArray(dim?.itens) ? dim.itens : (dimJson.dimensionamento?.itens || []);
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("DIMENSIONAMENTO_IA");
ws.addRow(["grupo","item","funcao","qtd","preco","periodicidade","obs"]);
for (const it of itens) ws.addRow([it.grupo, it.item||it.nome, it.funcao, it.quantidade, it.preco_unitario??it.preco_unitario_estimado, it.periodicidade, it.observacoes]);
await wb.xlsx.writeFile(path.join(OUT,"dimensionamento-ia.xlsx"));

const gt = JSON.parse(fs.readFileSync(GT,"utf8"));
const comparacao = {
  bid_id: BID_ID,
  url: `${BASE}/oportunidades/${BID_ID}`,
  proposta_url: `${BASE}/oportunidades/${BID_ID}/proposta`,
  pricing_ok: pricing.ok===true,
  pricing: pricing.ok ? { uf: pricing.params?.uf, piso: pricing.params?.piso_mensal, funcoes: pricing.params?.funcoes?.length, status: "confirmed" } : pricing,
  dimensionamento: { http: dimRes.status, success: dimJson.success===true, error: dimJson.error||null, itens: itens.length, valor: dim?.valor_total_estimado ?? dimJson.dimensionamento?.valor_total_estimado },
  ground_truth: gt.totais,
  gap_notes: [
    "IA viu só RFP (RFI xls não suportado).",
    "Ground truth Seguro tem 52 postos e comercial R$ 1.273.906 — quantitativos finos vêm da planilha de levantamento, não do RFP."
  ]
};
fs.writeFileSync(path.join(OUT,"comparacao-ia.json"), JSON.stringify(comparacao,null,2));
await admin.from("bids").update({ status: "dimensionamento", stage: "dimensionamento" }).eq("id", BID_ID);
console.log(JSON.stringify(comparacao,null,2));
