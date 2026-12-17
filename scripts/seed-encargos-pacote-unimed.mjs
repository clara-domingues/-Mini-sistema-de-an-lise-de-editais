/**
 * Pendência #5 — grava pacote versionado de encargos na CCT Unimed CE.
 * npx tsx --env-file=.env.local scripts/seed-encargos-pacote-unimed.mjs
 */
import { createClient } from "@supabase/supabase-js";
import {
  PACOTE_VIGILANCIA_CE_2026,
  totalPacotePct,
  validarPacote,
} from "../lib/encargos-pacote";

const CCT_ID = "108b0941-a6d1-40d8-94c8-4e9d5e39d772";
const TENANT = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const avisos = validarPacote(PACOTE_VIGILANCIA_CE_2026);
if (avisos.length) {
  console.error({ avisos });
  process.exit(1);
}

const { data, error } = await sb
  .from("collective_agreements")
  .update({
    encargos: PACOTE_VIGILANCIA_CE_2026,
    updated_at: new Date().toISOString(),
  })
  .eq("id", CCT_ID)
  .eq("tenant_id", TENANT)
  .select("id,name,encargos")
  .single();

if (error) {
  console.error(error);
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      pacote: PACOTE_VIGILANCIA_CE_2026.pacote,
      total_pct: totalPacotePct(PACOTE_VIGILANCIA_CE_2026),
      cct_id: data.id,
      encargos: data.encargos,
    },
    null,
    2
  )
);
