import { NextResponse } from "next/server";
import {
  createServerClient,
  type CookieOptions,
} from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";
import { extrairItensSalvos, normalizarItem } from "@/lib/dimensionamento";
import { carregarInsumosBid } from "@/lib/aplicar-insumos-bid";
import {
  montarLinhasVolumetria,
  totaisVolumetria,
} from "@/lib/exportVolumetria";
import {
  normalizarLinhasVolumetria,
  resumoVolumetria,
  type BidVolumetria,
} from "@/lib/bid-volumetria";

export const runtime = "nodejs";

async function createSupabase() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get: (n: string) => cookieStore.get(n)?.value,
        set(n: string, v: string, o: CookieOptions) {
          try {
            cookieStore.set({ name: n, value: v, ...o });
          } catch {
            /* ignore */
          }
        },
        remove(n: string, o: CookieOptions) {
          try {
            cookieStore.set({ name: n, value: "", ...o, maxAge: 0 });
          } catch {
            /* ignore */
          }
        },
      },
    }
  );
}

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const { id: bidId } = await ctx.params;
    const supabase = await createSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });
    }
    const tenantId = await getTenantId(supabase);
    if (!tenantId) {
      return NextResponse.json(
        { error: "Empresa não encontrada." },
        { status: 403 }
      );
    }

    const { data, error } = await supabase
      .from("bid_volumetria")
      .select("*")
      .eq("bid_id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const vol = data
      ? ({
          ...data,
          linhas: normalizarLinhasVolumetria(data.linhas),
        } as BidVolumetria)
      : null;

    return NextResponse.json({
      success: true,
      volumetria: vol,
      resumo: vol ? resumoVolumetria(vol.linhas) : null,
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Erro interno." }, { status: 500 });
  }
}

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const { id: bidId } = await ctx.params;
    const supabase = await createSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });
    }
    const tenantId = await getTenantId(supabase);
    if (!tenantId) {
      return NextResponse.json(
        { error: "Empresa não encontrada." },
        { status: 403 }
      );
    }

    const { data: bid } = await supabase
      .from("bids")
      .select("id")
      .eq("id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (!bid) {
      return NextResponse.json(
        { error: "Edital não encontrado." },
        { status: 404 }
      );
    }

    const body = await req.json();
    const action = typeof body.action === "string" ? body.action : "save";

    const { data: existing } = await supabase
      .from("bid_volumetria")
      .select("*")
      .eq("bid_id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (action === "generate") {
      let itensBody = Array.isArray(body?.dimensionamento?.itens)
        ? body.dimensionamento.itens
        : null;
      let itens = Array.isArray(itensBody)
        ? itensBody.map(normalizarItem)
        : [];
      if (itens.length === 0) {
        const { data: dim } = await supabase
          .from("edital_dimensionamentos")
          .select("itens")
          .eq("edital_id", bidId)
          .eq("tenant_id", tenantId)
          .maybeSingle();
        itens = extrairItensSalvos(dim?.itens).map(normalizarItem);
      }
      const insumos = await carregarInsumosBid(supabase, tenantId, bidId);
      const linhas = montarLinhasVolumetria({
        bidId,
        itens,
        params: insumos.params,
      });
      if (linhas.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Não há postos/funções no dimensionamento nem nos parâmetros. Gere a volumetria a partir do edital/planilha.",
          },
          { status: 422 }
        );
      }
      const source =
        linhas[0]?.origem === "bid_pricing_params"
          ? "params"
          : "dimensionamento";
      const payload = {
        bid_id: bidId,
        tenant_id: tenantId,
        status: "draft" as const,
        linhas,
        source,
        notes: null,
        confirmed_at: null,
        confirmed_by: null,
      };
      const { data, error } = await supabase
        .from("bid_volumetria")
        .upsert(payload, { onConflict: "bid_id" })
        .select("*")
        .single();
      if (error) {
        return NextResponse.json(
          { success: false, error: error.message },
          { status: 500 }
        );
      }
      const vol = {
        ...data,
        linhas: normalizarLinhasVolumetria(data.linhas),
      } as BidVolumetria;
      return NextResponse.json({
        success: true,
        volumetria: vol,
        resumo: totaisVolumetria(vol.linhas),
      });
    }

    if (action === "confirm") {
      const linhas = normalizarLinhasVolumetria(
        body.linhas ?? existing?.linhas ?? []
      );
      if (linhas.length === 0) {
        return NextResponse.json(
          {
            success: false,
            error: "Confirme ao menos uma linha de volumetria.",
          },
          { status: 422 }
        );
      }
      const payload = {
        bid_id: bidId,
        tenant_id: tenantId,
        status: "confirmed" as const,
        linhas,
        source: existing?.source ?? "manual",
        notes:
          typeof body.notes === "string" ? body.notes.slice(0, 1000) : existing?.notes ?? null,
        confirmed_at: new Date().toISOString(),
        confirmed_by: user.id,
      };
      const { data, error } = await supabase
        .from("bid_volumetria")
        .upsert(payload, { onConflict: "bid_id" })
        .select("*")
        .single();
      if (error) {
        return NextResponse.json(
          { success: false, error: error.message },
          { status: 500 }
        );
      }
      const vol = {
        ...data,
        linhas: normalizarLinhasVolumetria(data.linhas),
      } as BidVolumetria;
      return NextResponse.json({
        success: true,
        volumetria: vol,
        resumo: totaisVolumetria(vol.linhas),
      });
    }

    if (action === "reopen") {
      if (!existing) {
        return NextResponse.json(
          { success: false, error: "Não há volumetria para reabrir." },
          { status: 404 }
        );
      }
      const { data, error } = await supabase
        .from("bid_volumetria")
        .update({
          status: "draft",
          confirmed_at: null,
          confirmed_by: null,
        })
        .eq("bid_id", bidId)
        .eq("tenant_id", tenantId)
        .select("*")
        .single();
      if (error) {
        return NextResponse.json(
          { success: false, error: error.message },
          { status: 500 }
        );
      }
      const vol = {
        ...data,
        linhas: normalizarLinhasVolumetria(data.linhas),
      } as BidVolumetria;
      return NextResponse.json({
        success: true,
        volumetria: vol,
        resumo: totaisVolumetria(vol.linhas),
      });
    }

    // save (rascunho)
    const linhas = normalizarLinhasVolumetria(body.linhas ?? []);
    if (linhas.length === 0) {
      return NextResponse.json(
        { success: false, error: "Informe ao menos uma linha." },
        { status: 422 }
      );
    }
    const payload = {
      bid_id: bidId,
      tenant_id: tenantId,
      status: "draft" as const,
      linhas,
      source: existing?.source ?? "manual",
      notes:
        typeof body.notes === "string"
          ? body.notes.slice(0, 1000)
          : existing?.notes ?? null,
      confirmed_at: null,
      confirmed_by: null,
    };
    const { data, error } = await supabase
      .from("bid_volumetria")
      .upsert(payload, { onConflict: "bid_id" })
      .select("*")
      .single();
    if (error) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 500 }
      );
    }
    const vol = {
      ...data,
      linhas: normalizarLinhasVolumetria(data.linhas),
    } as BidVolumetria;
    return NextResponse.json({
      success: true,
      volumetria: vol,
      resumo: totaisVolumetria(vol.linhas),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { success: false, error: "Erro interno." },
      { status: 500 }
    );
  }
}
