import type { SupabaseClient } from "@supabase/supabase-js";

export async function getTenantId(
  supabase: SupabaseClient
): Promise<string | null> {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("tenant_members")
    .select("tenant_id")
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();

  if (error || !data?.tenant_id) {
    return null;
  }

  return data.tenant_id;
}

export async function deductAiCredit(
  supabase: SupabaseClient,
  tenantId: string
): Promise<boolean> {
  const { data, error } = await supabase.rpc("debit_tenant_ai_credit", {
    p_tenant_id: tenantId,
  });

  if (error) {
    console.error("Erro ao atualizar créditos:", error.message);
    return false;
  }

  return data === true;
}
