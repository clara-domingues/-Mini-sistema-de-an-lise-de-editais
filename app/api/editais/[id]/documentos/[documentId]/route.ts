import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";

export const runtime = "nodejs";

const BUCKET = "editais";

export async function GET(
  req: Request,
  {
    params,
  }: {
    params: Promise<{ id: string; documentId: string }>;
  },
) {
  try {
    const { id: editalId, documentId } = await params;
    const cookieStore = await cookies();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get: (name: string) => cookieStore.get(name)?.value,
          set(name: string, value: string, options: CookieOptions) {
            try {
              cookieStore.set({ name, value, ...options });
            } catch {}
          },
          remove(name: string, options: CookieOptions) {
            try {
              cookieStore.set({
                name,
                value: "",
                ...options,
                maxAge: 0,
              });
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
        { error: "Sessão inválida ou expirada." },
        { status: 401 },
      );
    }

    const tenantId = await getTenantId(supabase);

    if (!tenantId) {
      return NextResponse.json(
        { error: "Conta sem empresa associada." },
        { status: 403 },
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
        { error: "Erro ao localizar o edital." },
        { status: 500 },
      );
    }

    if (!edital) {
      return NextResponse.json(
        { error: "Edital não encontrado ou sem permissão." },
        { status: 404 },
      );
    }

    const { data: documento, error: documentoError } = await supabase
      .from("bid_documents")
      .select("id, file_path")
      .eq("id", documentId)
      .eq("bid_id", editalId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (documentoError) {
      console.error("Erro ao consultar anexo:", documentoError);
      return NextResponse.json(
        { error: "Erro ao localizar o anexo." },
        { status: 500 },
      );
    }

    if (!documento) {
      return NextResponse.json(
        { error: "Anexo não encontrado ou sem permissão." },
        { status: 404 },
      );
    }

    const download =
      new URL(req.url).searchParams.get("download") === "true";

    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(documento.file_path, 120, {
        download,
      });

    if (error || !data?.signedUrl) {
      console.error("Erro ao gerar URL do anexo:", error);
      return NextResponse.json(
        { error: "Não foi possível acessar o anexo." },
        { status: 500 },
      );
    }

    return NextResponse.redirect(data.signedUrl, {
      headers: {
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Erro na rota de anexos:", error);

    return NextResponse.json(
      { error: "Erro interno ao acessar o anexo." },
      { status: 500 },
    );
  }
}
