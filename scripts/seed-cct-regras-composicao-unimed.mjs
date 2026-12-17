/**
 * Pendência #2 — grava regras_composicao na CCT Unimed CE.
 * npx tsx --env-file=.env.local scripts/seed-cct-regras-composicao-unimed.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { REGRAS_VIGILANCIA_CE } from "../lib/cct-regras-composicao";

const CCT_ID = "108b0941-a6d1-40d8-94c8-4e9d5e39d772";
const TENANT = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const { data, error } = await sb
  .from("collective_agreements")
  .update({
    regras_composicao: REGRAS_VIGILANCIA_CE,
    updated_at: new Date().toISOString(),
  })
  .eq("id", CCT_ID)
  .eq("tenant_id", TENANT)
  .select("id,name,regras_composicao")
  .single();

if (error) {
  console.error(error);
  process.exit(1);
}

// CCT passa a ser a fonte; zera periculosidade hardcoded nos cargos vigilância.
const { data: rolesUpdated, error: roleErr } = await sb
  .from("job_roles")
  .update({ periculosidade_pct: 0, updated_at: new Date().toISOString() })
  .eq("tenant_id", TENANT)
  .eq("cct_id", CCT_ID)
  .gt("periculosidade_pct", 0)
  .select("id,nome");

if (roleErr) {
  console.error(roleErr);
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      cct: data,
      cargos_peric_zerados: (rolesUpdated || []).map((r) => r.nome),
    },
    null,
    2
  )
);
