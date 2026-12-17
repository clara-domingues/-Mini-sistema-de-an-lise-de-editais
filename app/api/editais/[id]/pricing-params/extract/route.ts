import { NextResponse } from "next/server";
import {
  createServerClient,
  type CookieOptions,
} from "@supabase/ssr";
import { cookies } from "next/headers";
import { deductAiCredit, getTenantId } from "@/lib/tenant";
import { extrairESalvarBidPricingParams } from "@/lib/extrair-bid-pricing-params";

export const runtime = "nodejs";
export const maxDuration = 120;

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

export async function POST(req: Request, ctx: RouteCtx) {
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

    let force = false;
    try {
      const body = await req.json();
      force = body?.force === true;
    } catch {
      force = false;
    }

    const { data: bid } = await supabase
      .from("bids")
      .select("id, title")
      .eq("id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!bid) {
      return NextResponse.json(
        { success: false, error: "Edital não encontrado." },
        { status: 404 }
      );
    }

    // Se já existe e está travado sem force, não gasta crédito
    const { data: existing } = await supabase
      .from("bid_pricing_params")
      .select("id, status")
      .eq("bid_id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    const locked =
      existing &&
      (existing.status === "confirmed" || existing.status === "edited") &&
      !force;

    if (!locked) {
      const okCredit = await deductAiCredit(supabase, tenantId);
      if (!okCredit) {
        return NextResponse.json(
          { success: false, error: "Créditos de IA insuficientes." },
          { status: 402 }
        );
      }
    }

    const result = await extrairESalvarBidPricingParams(supabase, {
      tenantId,
      bidId,
      force,
      titulo: bid.title ?? "",
    });

    if (!result.ok) {
      return NextResponse.json(
        { success: false, error: result.error },
        { status: result.status ?? 500 }
      );
    }

    return NextResponse.json({
      success: true,
      params: result.params,
      created: result.created,
      skipped: result.skipped,
      requires_confirmation: result.params.status !== "confirmed",
    });
  } catch (err) {
    console.error("Erro extract pricing-params:", err);
    return NextResponse.json({ success: false, error: "Erro interno." }, { status: 500 });
  }
}
