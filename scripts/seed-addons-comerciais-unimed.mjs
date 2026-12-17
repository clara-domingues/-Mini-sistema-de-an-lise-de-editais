/**
 * Pendência #6 — grava add-ons comerciais explícitos no bid Unimed.
 * npx tsx --env-file=.env.local scripts/seed-addons-comerciais-unimed.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { ADDONS_PRESET_UNIMED } from "../lib/addons-comerciais";

const BID_ID = "f8dbac49-731a-4940-81c6-7b8f9404833d";
const TENANT = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const { data, error } = await sb
  .from("bid_pricing_params")
  .update({
    addons_comerciais: ADDONS_PRESET_UNIMED,
    updated_at: new Date().toISOString(),
  })
  .eq("bid_id", BID_ID)
  .eq("tenant_id", TENANT)
  .select("id,bid_id,addons_comerciais")
  .single();

if (error) {
  console.error(error);
  process.exit(1);
}

console.log(JSON.stringify({ ok: true, params: data }, null, 2));
