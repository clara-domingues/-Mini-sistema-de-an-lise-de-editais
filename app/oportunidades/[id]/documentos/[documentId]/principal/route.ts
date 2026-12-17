
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";

export const runtime = "nodejs";

const BUCKET = "editais";
const URL_EXPIRATION_SECONDS = 60;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: editalId } = await params;

    if (!editalId) {
      return NextResponse.json(
        { error: "Identificação do edital inválida." },
        { status: 400 }
      );
    }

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
              cookieStore.set({
                name,
                value: "",
                ...options,
                maxAge: 0,
              });
            } catch {}
          },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Sessão inválida ou expirada." },
        { status: 401 }
      );
    }

    const tenantId = await getTenantId(supabase);

    if (!tenantId) {
      return NextResponse.json(
        { error: "Conta sem empresa associada." },
        { status: 403 }
      );
    }

    const { data: edital, error: editalError } = await supabase
      .from("bids")
      .select("id, file_path")
      .eq("id", editalId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (editalError || !edital) {
      return NextResponse.json(
        { error: "Edital não encontrado." },
        { status: 404 }
      );
    }

    if (!edital.file_path) {
      return NextResponse.json(
        { error: "Este edital não possui PDF principal." },
        { status: 404 }
      );
    }

    const { data: arquivo, error: storageError } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(edital.file_path, URL_EXPIRATION_SECONDS);

    if (storageError || !arquivo?.signedUrl) {
      console.error("Erro ao gerar URL do PDF principal:", storageError);

      return NextResponse.json(
        { error: "Não foi possível acessar o PDF principal." },
        { status: 500 }
      );
    }

    return NextResponse.redirect(arquivo.signedUrl);
  } catch (error) {
    console.error("Erro ao acessar PDF principal:", error);

    return NextResponse.json(
      { error: "Erro interno ao acessar o PDF principal." },
      { status: 500 }
    );
  }
}
