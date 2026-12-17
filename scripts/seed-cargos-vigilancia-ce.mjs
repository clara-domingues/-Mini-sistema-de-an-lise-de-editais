/**
 * Pendência #1 — cargos de vigilância/portaria no tenant E2E.
 * npx tsx --env-file=.env.local scripts/seed-cargos-vigilancia-ce.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  extrairItensSalvos,
  normalizarItem,
} from "../lib/dimensionamento";
import { montarLinhasVolumetria } from "../lib/exportVolumetria";
import { montarPlanilhaAbertaDoBid } from "../lib/gerar-planilha-aberta";
import { carregarInsumosBid } from "../lib/aplicar-insumos-bid";

const TENANT = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const BID = "f8dbac49-731a-4940-81c6-7b8f9404833d";
const CCT_ID = "108b0941-a6d1-40d8-94c8-4e9d5e39d772";

/** Cargos canônicos alinhados ao Unimed / CCT CE. */
const CARGOS = [
  {
    nome: "OPERADOR DE CFTV 24H",
    escala: "24h",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "OPERADOR DE CFTV 12X36 DIURNO",
    escala: "12x36 diurno",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "OPERADOR DE CFTV 12X36 NOTURNO",
    escala: "12x36 noturno",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "OPERADOR CFTV",
    escala: "12x36",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "PORTEIRO 24H",
    escala: "24h",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "PORTEIRO 12X36 DIURNO",
    escala: "12x36 diurno",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "PORTEIRO 12X36 DIURNO COM 1 EFETIVO",
    escala: "12x36 diurno",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "PORTEIRO 44H",
    escala: "44h",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "PORTEIRO - SEG A SEX",
    escala: "seg-sex",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "PORTEIRO - SEG A SÁB",
    escala: "seg-sab",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "PORTEIRO - CONTROLADOR DE ACESSO | SEG A SEX",
    escala: "seg-sex",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "VIGILANTE 24H",
    escala: "24h",
    periculosidade_pct: 30,
    insalubridade_pct: 0,
  },
  {
    nome: "VIGILANTE SUPERVISOR 24H",
    escala: "24h",
    periculosidade_pct: 30,
    insalubridade_pct: 0,
  },
  {
    nome: "VIGILANCIA PATRIMONIAL 24H",
    escala: "24h",
    periculosidade_pct: 30,
    insalubridade_pct: 0,
  },
  {
    nome: "VIGILANTE 12X36 DIURNO COM SDF",
    escala: "12x36 diurno",
    periculosidade_pct: 30,
    insalubridade_pct: 0,
  },
  {
    nome: "VIGILANTE 12X36 NOTURNO",
    escala: "12x36 noturno",
    periculosidade_pct: 30,
    insalubridade_pct: 0,
  },
  {
    nome: "VIGILANTE 12X36 NOTURNO COM 1 EFETIVO",
    escala: "12x36 noturno",
    periculosidade_pct: 30,
    insalubridade_pct: 0,
  },
  {
    nome: "CONTROLADOR DE ACESSO 12X36 DIURNO",
    escala: "12x36 diurno",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "CONTROLADOR DE ACESSO - SEG A SEX",
    escala: "seg-sex",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "RECEPCIONISTA - SEG A SEX",
    escala: "seg-sex",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
  {
    nome: "ELETRICISTA 44H",
    escala: "44h",
    periculosidade_pct: 0,
    insalubridade_pct: 0,
  },
];

const norm = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

async function main() {
  const { data: existing } = await sb
    .from("job_roles")
    .select("id,nome")
    .eq("tenant_id", TENANT);

  const byName = new Map((existing || []).map((r) => [norm(r.nome), r]));

  let inserted = 0;
  let updated = 0;

  for (const cargo of CARGOS) {
    const key = norm(cargo.nome);
    const row = {
      tenant_id: TENANT,
      nome: cargo.nome,
      escala: cargo.escala,
      insalubridade_pct: cargo.insalubridade_pct,
      periculosidade_pct: cargo.periculosidade_pct,
      cct_id: CCT_ID,
      notes: "Seed pendência #1 — vigilância CE / Unimed Segurança",
      active: true,
      updated_at: new Date().toISOString(),
    };

    const prev = byName.get(key);
    if (prev) {
      const { error } = await sb.from("job_roles").update(row).eq("id", prev.id);
      if (error) throw error;
      updated++;
    } else {
      const { error } = await sb.from("job_roles").insert({
        id: randomUUID(),
        ...row,
      });
      if (error) throw error;
      inserted++;
    }
  }

  // Validação: funções da volumetria Unimed vs cargos
  const { data: dim } = await sb
    .from("edital_dimensionamentos")
    .select("itens")
    .eq("edital_id", BID)
    .maybeSingle();
  const itens = extrairItensSalvos(dim?.itens).map(normalizarItem);
  const insumos = await carregarInsumosBid(sb, TENANT, BID);
  const { data: params } = await sb
    .from("bid_pricing_params")
    .select("*")
    .eq("bid_id", BID)
    .maybeSingle();

  const linhas = montarLinhasVolumetria({
    bidId: BID,
    itens,
    params: params || insumos.params,
  });
  const funcoes = [...new Set(linhas.map((l) => l.funcao))];
  const roleNames = new Set(insumos.roles.map((r) => norm(r.nome)));
  // recarrega roles após seed
  const insumos2 = await carregarInsumosBid(sb, TENANT, BID);
  const roleNames2 = new Set(insumos2.roles.map((r) => norm(r.nome)));

  const matched = [];
  const missing = [];
  for (const f of funcoes) {
    if (roleNames2.has(norm(f))) matched.push(f);
    else missing.push(f);
  }

  const { data: cct } = await sb
    .from("collective_agreements")
    .select("id,name,piso_mensal,encargos,beneficios,notes")
    .eq("id", CCT_ID)
    .maybeSingle();

  const gerado = montarPlanilhaAbertaDoBid({
    bidId: BID,
    titulo: "E2E",
    cliente: "Unimed",
    itens,
    insumos: insumos2,
    cct,
  });

  const withRole = gerado.posts.filter((p) => p.roleId).length;

  const report = {
    ok: missing.length === 0,
    inserted,
    updated,
    funcoes_volumetria: funcoes.length,
    matched: matched.length,
    missing,
    posts_com_role: withRole,
    posts_total: gerado.posts.length,
    custo_mo: gerado.totalMontante,
  };

  const outDir = path.resolve(
    "docs/seguro-agente/bids/unimed-seguranca/_e2e-ia-rfp-planilha"
  );
  fs.writeFileSync(
    path.join(outDir, "cargos-vigilancia-seed.json"),
    JSON.stringify(report, null, 2),
    "utf8"
  );
  console.log(JSON.stringify(report, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
