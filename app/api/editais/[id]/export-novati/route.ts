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
  gerarCsvNovati,
  gerarXlsxNovati,
  NOVATI_LAYOUT_VERSION,
  type NovatiExportInput,
} from "@/lib/exportNovati";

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

export async function POST(req: Request, ctx: Ctx) {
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
      return NextResponse.json({ error: "Empresa não encontrada." }, { status: 403 });
    }

    let format: "xlsx" | "csv" = "xlsx";
    let itensBody: unknown = null;
    try {
      const body = await req.json();
      if (body?.format === "csv") format = "csv";
      if (Array.isArray(body?.dimensionamento?.itens)) {
        itensBody = body.dimensionamento.itens;
      }
    } catch {
      /* body opcional */
    }

    const { data: bid } = await supabase
      .from("bids")
      .select("id, title, client_id")
      .eq("id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (!bid) {
      return NextResponse.json({ error: "Edital não encontrado." }, { status: 404 });
    }

    let cliente: string | null = null;
    if (bid.client_id) {
      const { data: client } = await supabase
        .from("clients")
        .select("name")
        .eq("id", bid.client_id)
        .maybeSingle();
      cliente = client?.name ?? null;
    }

    let itens = Array.isArray(itensBody)
      ? (itensBody as Parameters<typeof normalizarItem>[0][]).map(normalizarItem)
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

    if (itens.length === 0) {
      return NextResponse.json(
        {
          error:
            "Não há itens no dimensionamento. Gere com IA ou aplique insumos antes de exportar para o Novati.",
        },
        { status: 422 }
      );
    }

    const insumos = await carregarInsumosBid(supabase, tenantId, bidId);
    const input: NovatiExportInput = {
      bidId,
      titulo: bid.title,
      cliente,
      itens,
      params: insumos.params,
      cctNome: insumos.cctNome,
    };

    if (format === "csv") {
      const { pacote } = gerarCsvNovati(input);
      return new NextResponse(pacote, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="novati_carga_${bidId}.csv"`,
          "X-Novati-Layout": NOVATI_LAYOUT_VERSION,
          "Cache-Control": "no-store",
        },
      });
    }

    const buffer = await gerarXlsxNovati(input);
    return new NextResponse(buffer as ArrayBuffer, {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="novati_carga_${bidId}.xlsx"`,
        "X-Novati-Layout": NOVATI_LAYOUT_VERSION,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Erro export Novati:", err);
    return NextResponse.json({ error: "Erro ao gerar carga Novati." }, { status: 500 });
  }
}
