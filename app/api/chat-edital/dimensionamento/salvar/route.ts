// app/api/chat-edital/dimensionamento/salvar/route.ts
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";
import {
  type ItemUniversal,
  prepararItemParaSalvar,
  totaisItens,
} from "@/lib/dimensionamento";

const MAX_ITENS = 500;

function textoSeguro(valor: unknown, fallback = "", max = 5000): string {
  return typeof valor === "string" ? valor.trim().slice(0, max) : fallback;
}

function ehObjeto(valor: unknown): valor is Record<string, unknown> {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor);
}

export async function POST(request: Request) {
  try {
    const cookieStore = await cookies();

    const supabase = createServerClient(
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
            } catch {}
          },
          remove(name: string, options: CookieOptions) {
            try {
              cookieStore.set({ name, value: "", ...options, maxAge: 0 });
            } catch {}
          },
        },
      },
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Sessão expirada. Faça login novamente." },
        { status: 401 },
      );
    }

    const tenantId = await getTenantId(supabase);

    if (!tenantId) {
      return NextResponse.json(
        { success: false, error: "Sua conta não está associada a uma empresa." },
        { status: 403 },
      );
    }

    let body: Record<string, unknown>;
    try {
      const lido = await request.json();
      body = ehObjeto(lido) ? lido : {};
    } catch {
      return NextResponse.json(
        { success: false, error: "Corpo da requisição inválido." },
        { status: 400 },
      );
    }

    const editalId = textoSeguro(body.editalId, "", 100);

    if (!editalId) {
      return NextResponse.json(
        { success: false, error: "O identificador do edital não foi informado." },
        { status: 400 },
      );
    }

    const { data: edital, error: editalError } = await supabase
      .from("bids")
      .select("id")
      .eq("id", editalId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (editalError) {
      console.error("Erro ao consultar edital:", editalError);
      return NextResponse.json(
        { success: false, error: "Não foi possível validar o edital." },
        { status: 500 },
      );
    }

    if (!edital) {
      return NextResponse.json(
        { success: false, error: "Edital não encontrado para esta empresa." },
        { status: 404 },
      );
    }

    const payload = ehObjeto(body.dimensionamento) ? body.dimensionamento : {};

    const itensRecebidos: ItemUniversal[] = Array.isArray(payload.itens)
      ? (payload.itens.filter(ehObjeto) as ItemUniversal[])
      : [];

    if (itensRecebidos.length > MAX_ITENS) {
      return NextResponse.json(
        { success: false, error: `O limite máximo é de ${MAX_ITENS} itens por dimensionamento.` },
        { status: 400 },
      );
    }

    // Subtotal e custo mensal são SEMPRE recalculados aqui (não confia no cliente).
    const itens = itensRecebidos.map(prepararItemParaSalvar);
    const totais = totaisItens(itens);

    const resumoEscopo = textoSeguro(
      body.resumoEscopo,
      textoSeguro(body.resumo_escopo, textoSeguro(payload.resumo_escopo)),
    );

    const premissas = Array.isArray(payload.premissas)
      ? payload.premissas.filter((p): p is string => typeof p === "string").slice(0, 50)
      : [];

    const valorTotalEstimado = totais.estimado > 0 ? totais.estimado : null;

    const { data: previo } = await supabase
      .from("edital_dimensionamentos")
      .select("itens")
      .eq("edital_id", editalId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    const briefingPrevio =
      previo?.itens &&
      typeof previo.itens === "object" &&
      !Array.isArray(previo.itens)
        ? (previo.itens as { briefing_comercial?: unknown }).briefing_comercial
        : undefined;

    const briefingNovo =
      payload.briefing_comercial && typeof payload.briefing_comercial === "object"
        ? payload.briefing_comercial
        : briefingPrevio;

    // MESMO formato da geração: objeto { itens: [...] } na coluna `itens`.
    const registro = {
      edital_id: editalId,
      tenant_id: tenantId,
      resumo_escopo: resumoEscopo,
      itens: {
        versao: 1,
        resumo_escopo: resumoEscopo,
        premissas,
        ...(briefingNovo ? { briefing_comercial: briefingNovo } : {}),
        itens,
        totais,
      },
      valor_total_estimado: valorTotalEstimado,
    };

    const { data, error } = await supabase
      .from("edital_dimensionamentos")
      .upsert(registro, { onConflict: "edital_id" })
      .select()
      .single();

    if (error) {
      console.error("Erro ao salvar dimensionamento:", error);
      return NextResponse.json(
        { success: false, error: "Não foi possível salvar o dimensionamento." },
        { status: 500 },
      );
    }

    return NextResponse.json({
      success: true,
      message: "Dimensionamento salvo com sucesso.",
      totais,
      dimensionamento: data,
    });
  } catch (error) {
    console.error("Erro inesperado ao salvar dimensionamento:", error);
    return NextResponse.json(
      { success: false, error: "Ocorreu um erro inesperado ao salvar o dimensionamento." },
      { status: 500 },
    );
  }
}
