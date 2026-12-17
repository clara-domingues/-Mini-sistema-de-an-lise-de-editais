import { NextResponse } from "next/server";
import {
  createServerClient,
  type CookieOptions,
} from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";
import {
  carregarInsumosBid,
  enriquecerItensComInsumos,
  parametrosExportFromInsumos,
} from "@/lib/aplicar-insumos-bid";
import {
  extrairItensSalvos,
  totaisItens,
  calcularFormacaoPreco,
} from "@/lib/dimensionamento";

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

/** Reaplica CCT/cargos/kits/encargos no dimensionamento salvo do bid. */
export async function POST(_req: Request, ctx: Ctx) {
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

    const { data: salvo, error } = await supabase
      .from("edital_dimensionamentos")
      .select("resumo_escopo, itens, valor_total_estimado")
      .eq("edital_id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }
    if (!salvo) {
      return NextResponse.json(
        {
          success: false,
          error: "Não há dimensionamento salvo. Gere com IA antes de aplicar insumos.",
        },
        { status: 404 }
      );
    }

    const base = extrairItensSalvos(salvo.itens);
    // Remove linhas já calculadas por insumos para regenerar limpo
    const limpos = base.filter(
      (i) =>
        !(
          typeof i.id === "string" &&
          i.id.startsWith("insumo-")
        )
    );

    const insumos = await carregarInsumosBid(supabase, tenantId, bidId);
    if (!insumos.params) {
      return NextResponse.json(
        {
          success: false,
          error: "Sem parâmetros do bid. Extraia/confirme na seção de parâmetros.",
        },
        { status: 422 }
      );
    }

    const { itens, aplicados } = enriquecerItensComInsumos(limpos, insumos);
    const totais = totaisItens(itens);
    const formacao = calcularFormacaoPreco(
      totais.mensal,
      Number(insumos.params.despesas_adm_pct ?? 0),
      Number(insumos.params.impostos_pct ?? 0),
      Number(insumos.params.lucro_pct ?? 0)
    );

    const premissas =
      salvo.itens &&
      !Array.isArray(salvo.itens) &&
      Array.isArray((salvo.itens as { premissas?: unknown }).premissas)
        ? (salvo.itens as { premissas: string[] }).premissas
        : [];

    const registro = {
      edital_id: bidId,
      tenant_id: tenantId,
      resumo_escopo: salvo.resumo_escopo,
      itens: {
        versao: 1,
        resumo_escopo: salvo.resumo_escopo,
        premissas,
        itens,
        totais,
      },
      valor_total_estimado: totais.estimado > 0 ? totais.estimado : null,
    };

    const { error: saveError } = await supabase
      .from("edital_dimensionamentos")
      .upsert(registro, { onConflict: "edital_id" });

    if (saveError) {
      return NextResponse.json({ success: false, error: saveError.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      aplicados,
      parametros: parametrosExportFromInsumos(insumos),
      formacao_preco: formacao,
      pricing_status: insumos.params.status,
      dimensionamento: {
        versao: 1,
        resumo_escopo: salvo.resumo_escopo,
        premissas,
        itens,
        totais,
        valor_total_estimado: totais.estimado > 0 ? totais.estimado : null,
      },
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ success: false, error: "Erro interno." }, { status: 500 });
  }
}
