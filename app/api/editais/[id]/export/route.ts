// app/api/editais/[id]/export/route.ts
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";
import {
  gerarPlanilhaDimensionamento,
  type ItemExport,
  type ParametrosExport,
} from "@/lib/exportDimensionamento";
import {
  carregarInsumosBid,
  parametrosExportFromInsumos,
} from "@/lib/aplicar-insumos-bid";

export const runtime = "nodejs";

function lerParametros(bruto: unknown): ParametrosExport | null {
  if (bruto === null || typeof bruto !== "object") return null;
  const p = bruto as Record<string, unknown>;

  const pct = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
  };

  return {
    uf: typeof p.uf === "string" ? p.uf.trim().slice(0, 2).toUpperCase() : null,
    convencao: typeof p.convencao === "string" ? p.convencao.trim().slice(0, 200) : null,
    despesas_pct: pct(p.despesas_pct),
    impostos_pct: pct(p.impostos_pct),
    lucro_pct: pct(p.lucro_pct),
  };
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: editalId } = await params;
    const cookieStore = await cookies();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get: (name: string) => cookieStore.get(name)?.value,
          set(name: string, value: string, options: CookieOptions) {
            try { cookieStore.set({ name, value, ...options }); } catch {}
          },
          remove(name: string, options: CookieOptions) {
            try { cookieStore.set({ name, value: "", ...options, maxAge: 0 }); } catch {}
          },
        },
      },
    );

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sessão inválida ou expirada." }, { status: 401 });

    const tenantId = await getTenantId(supabase);
    if (!tenantId) return NextResponse.json({ error: "Conta sem empresa associada." }, { status: 403 });

    const { data: edital } = await supabase
      .from("bids").select("id").eq("id", editalId).eq("tenant_id", tenantId).maybeSingle();
    if (!edital) return NextResponse.json({ error: "Edital não encontrado." }, { status: 404 });

    const body = await req.json();

    // Só os itens do edital. `funcoes`/`blocos` do payload são ignorados de propósito.
    const itens: ItemExport[] = Array.isArray(body?.dimensionamento?.itens)
      ? body.dimensionamento.itens
      : [];

    if (itens.length === 0) {
      return NextResponse.json(
        { error: "Não há itens no dimensionamento. Gere com IA ou adicione itens antes de exportar." },
        { status: 422 },
      );
    }

    // Prefere parâmetros confirmados/sugeridos do bid; body.parametros sobrescreve.
    const insumos = await carregarInsumosBid(supabase, tenantId, editalId);
    const doBid = parametrosExportFromInsumos(insumos);
    const doBody = lerParametros(body.parametros);
    const parametros: ParametrosExport = {
      uf: doBody?.uf ?? doBid.uf ?? null,
      convencao: doBody?.convencao ?? doBid.convencao ?? null,
      despesas_pct: doBody?.despesas_pct ?? doBid.despesas_pct ?? null,
      impostos_pct: doBody?.impostos_pct ?? doBid.impostos_pct ?? null,
      lucro_pct: doBody?.lucro_pct ?? doBid.lucro_pct ?? null,
    };

    const buffer = await gerarPlanilhaDimensionamento({
      titulo: typeof body.titulo === "string" ? body.titulo : null,
      valorEstimado:
        body.valorEstimado !== null && Number.isFinite(Number(body.valorEstimado))
          ? Number(body.valorEstimado)
          : null,
      itens,
      parametros,
    });

    return new NextResponse(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="dimensionamento_${editalId}.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("Erro ao exportar dimensionamento:", e);
    return NextResponse.json({ error: "Erro ao gerar o Excel." }, { status: 500 });
  }
}
