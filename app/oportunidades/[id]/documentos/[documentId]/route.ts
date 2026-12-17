
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";

export const runtime = "nodejs";

const BUCKET = "editais";
const URL_EXPIRATION_SECONDS = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string; documentId: string }> }
) {
  try {
    const { id: editalId, documentId } = await params;

    if (!editalId || !documentId) {
      return NextResponse.json(
        { error: "Identificação do edital ou documento inválida." },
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
      .select("id")
      .eq("id", editalId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (editalError || !edital) {
      return NextResponse.json(
        { error: "Edital não encontrado." },
        { status: 404 }
      );
    }

    const { data: documento, error: documentoError } = await supabase
      .from("bid_documents")
      .select("id, bid_id, tenant_id, file_name, file_path")
      .eq("id", documentId)
      .eq("bid_id", editalId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (documentoError || !documento) {
      return NextResponse.json(
        { error: "Documento não encontrado." },
        { status: 404 }
      );
    }

    const { data: arquivo, error: storageError } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(documento.file_path, URL_EXPIRATION_SECONDS, {
        download: false,
      });

    if (storageError || !arquivo?.signedUrl) {
      console.error("Erro ao gerar URL do documento:", storageError);

      return NextResponse.json(
        { error: "Não foi possível acessar o documento." },
        { status: 500 }
      );
    }

    const url = new URL(request.url);
    const baixar = url.searchParams.get("download") === "true";

    if (baixar) {
      const { data: linkDownload, error: downloadError } =
        await supabase.storage
          .from(BUCKET)
          .createSignedUrl(documento.file_path, URL_EXPIRATION_SECONDS, {
            download: documento.file_name,
          });

      if (downloadError || !linkDownload?.signedUrl) {
        return NextResponse.json(
          { error: "Não foi possível gerar o link de download." },
          { status: 500 }
        );
      }

      return NextResponse.redirect(linkDownload.signedUrl);
    }

    return NextResponse.redirect(arquivo.signedUrl);
  } catch (error) {
    console.error("Erro ao acessar documento:", error);

    return NextResponse.json(
      { error: "Erro interno ao acessar o documento." },
      { status: 500 }
    );
  }
}
