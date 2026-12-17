import { NextResponse } from "next/server";
import {
  createServerClient,
  type CookieOptions,
} from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";
import {
  ENCARGOS_DEFAULT,
  normalizarBeneficios,
  normalizarEncargos,
  normalizarFuncoes,
  numeroOuNull,
  textoOuNull,
  type BidPricingStatus,
} from "@/lib/bid-pricing-params";
import { normalizarAddonsComerciais } from "@/lib/addons-comerciais";

export const runtime = "nodejs";

async function createSupabase() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
        set(name: string, value: string, options: CookieOptions) {
          try {
            cookieStore.set({ name, value, ...options });
          } catch {
            /* ignore */
          }
        },
        remove(name: string, options: CookieOptions) {
          try {
            cookieStore.set({ name, value: "", ...options, maxAge: 0 });
          } catch {
            /* ignore */
          }
        },
      },
    }
  );
}

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: RouteCtx) {
  try {
    const { id: bidId } = await ctx.params;
    const supabase = await createSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Sessão inválida." }, { status: 401 });
    }
    const tenantId = await getTenantId(supabase);
    if (!tenantId) {
      return NextResponse.json({ success: false, error: "Empresa não encontrada." }, { status: 403 });
    }

    const { data, error } = await supabase
      .from("bid_pricing_params")
      .select("*, collective_agreements(id, name, uf)")
      .eq("bid_id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, params: data });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ success: false, error: "Erro interno." }, { status: 500 });
  }
}

export async function PATCH(req: Request, ctx: RouteCtx) {
  try {
    const { id: bidId } = await ctx.params;
    const supabase = await createSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Sessão inválida." }, { status: 401 });
    }
    const tenantId = await getTenantId(supabase);
    if (!tenantId) {
      return NextResponse.json({ success: false, error: "Empresa não encontrada." }, { status: 403 });
    }

    const body = await req.json();
    const action = typeof body.action === "string" ? body.action : "save";

    const { data: existing, error: existingError } = await supabase
      .from("bid_pricing_params")
      .select("*")
      .eq("bid_id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (existingError) {
      return NextResponse.json({ success: false, error: existingError.message }, { status: 500 });
    }

    if (action === "confirm") {
      if (!existing) {
        return NextResponse.json(
          { success: false, error: "Não há parâmetros para confirmar. Extraia antes." },
          { status: 404 }
        );
      }

      const { data, error } = await supabase
        .from("bid_pricing_params")
        .update({
          status: "confirmed" satisfies BidPricingStatus,
          confirmed_at: new Date().toISOString(),
          confirmed_by: user.id,
        })
        .eq("id", existing.id)
        .eq("tenant_id", tenantId)
        .select("*, collective_agreements(id, name, uf)")
        .single();

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, params: data });
    }

    const confirming = action === "confirm_save";
    const nextStatus: BidPricingStatus = confirming
      ? "confirmed"
      : existing?.status === "suggested"
        ? "edited"
        : ((existing?.status as BidPricingStatus | undefined) ?? "edited");

    const payload = {
      tenant_id: tenantId,
      bid_id: bidId,
      status: nextStatus,
      cct_id: textoOuNull(body.cct_id, 80),
      uf: textoOuNull(body.uf, 2)?.toUpperCase() ?? null,
      city: textoOuNull(body.city, 80),
      categoria: textoOuNull(body.categoria, 80),
      sindicato: textoOuNull(body.sindicato, 160),
      piso_mensal: numeroOuNull(body.piso_mensal),
      beneficios: normalizarBeneficios(body.beneficios),
      encargos: normalizarEncargos(body.encargos ?? ENCARGOS_DEFAULT),
      despesas_adm_pct: numeroOuNull(body.despesas_adm_pct),
      impostos_pct: numeroOuNull(body.impostos_pct),
      lucro_pct: numeroOuNull(body.lucro_pct),
      addons_comerciais: normalizarAddonsComerciais(
        body.addons_comerciais ?? existing?.addons_comerciais ?? {}
      ),
      funcoes: normalizarFuncoes(body.funcoes),
      notes: textoOuNull(body.notes, 1000),
      source:
        existing?.source === "ia" || existing?.source === "merged"
          ? "merged"
          : "manual",
      confirmed_at: confirming ? new Date().toISOString() : null,
      confirmed_by: confirming ? user.id : null,
    };

    const { data, error } = await supabase
      .from("bid_pricing_params")
      .upsert(payload, { onConflict: "bid_id" })
      .select("*, collective_agreements(id, name, uf)")
      .single();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, params: data });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ success: false, error: "Erro interno." }, { status: 500 });
  }
}
