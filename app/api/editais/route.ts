
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { randomUUID } from "crypto";
import { getTenantId } from "@/lib/tenant";

export const runtime = "nodejs";

const BUCKET = "editais";
const MAX_FILE_SIZE = 15 * 1024 * 1024;
const MAX_TOTAL_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 10;

const TIPOS_PERMITIDOS: Record<
  string,
  { mime: string; assinatura: "pdf" | "zip" | "ole" }
> = {
  pdf: { mime: "application/pdf", assinatura: "pdf" },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    assinatura: "zip",
  },
  doc: { mime: "application/msword", assinatura: "ole" },
  xlsx: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    assinatura: "zip",
  },
  xls: { mime: "application/vnd.ms-excel", assinatura: "ole" },
};

function limparNomeArquivo(nome: string): string {
  const nomeLimpo = nome
    .normalize("NFKC")
    .replace(/[\/\\]/g, "_")
    .replace(/[^\p{L}\p{N}._ -]/gu, "")
    .replace(/\s+/g, "_")
    .replace(/\.{2,}/g, ".")
    .slice(0, 120);

  return nomeLimpo || "documento";
}

function obterExtensao(nome: string): string {
  const partes = nome.toLowerCase().split(".");
  return partes.length > 1 ? partes.pop() || "" : "";
}

function validarAssinatura(
  buffer: Buffer,
  tipo: "pdf" | "zip" | "ole"
): boolean {
  if (tipo === "pdf") {
    return buffer.subarray(0, 5).toString("ascii") === "%PDF-";
  }

  if (tipo === "zip") {
    return (
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      [0x03, 0x05, 0x07].includes(buffer[2]) &&
      [0x04, 0x06, 0x08].includes(buffer[3])
    );
  }

  const assinaturaOLE = Buffer.from([
    0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
  ]);

  return buffer.subarray(0, 8).equals(assinaturaOLE);
}

function respostaErro(mensagem: string, status: number) {
  return NextResponse.json({ error: mensagem }, { status });
}

export async function POST(request: Request) {
  const arquivosEnviados: string[] = [];
  let editalId: string | null = null;
  let supabase: Awaited<ReturnType<typeof criarSupabase>> | null = null;
  let tenantId: string | null = null;

  async function desfazerOperacao() {
    if (!supabase) return;

    if (arquivosEnviados.length > 0) {
      const { error } = await supabase.storage
        .from(BUCKET)
        .remove(arquivosEnviados);

      if (error) {
        console.error("Erro ao remover arquivos após falha:", error);
      }
    }

    if (editalId && tenantId) {
      const { error } = await supabase
        .from("bids")
        .delete()
        .eq("id", editalId)
        .eq("tenant_id", tenantId);

      if (error) {
        console.error("Erro ao remover edital após falha:", error);
      }
    }
  }

  try {
    supabase = await criarSupabase();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return respostaErro("Sessão expirada. Faça login novamente.", 401);
    }

    tenantId = await getTenantId(supabase);

    if (!tenantId) {
      return respostaErro(
        "Não foi possível identificar a empresa vinculada ao usuário.",
        403
      );
    }

    const formData = await request.formData();

    const titulo = String(formData.get("title") || "").trim();
    const descricao = String(formData.get("description") || "").trim();
    const clienteId = String(formData.get("client_id") || "").trim();
    const status = String(formData.get("status") || "analise_inicial").trim();
    const valorTexto = String(formData.get("estimated_value") || "").trim();
    const prazoTexto = String(formData.get("deadline") || "").trim();

    if (!titulo) {
      return respostaErro("Informe o título da oportunidade.", 400);
    }

    if (titulo.length > 500 || descricao.length > 10000) {
      return respostaErro("Título ou descrição muito longos.", 400);
    }

    let valorEstimado: number | null = null;

    if (valorTexto) {
      valorEstimado = Number(valorTexto);

      if (!Number.isFinite(valorEstimado) || valorEstimado < 0) {
        return respostaErro("Valor estimado inválido.", 400);
      }
    }

    let prazo: string | null = null;

    if (prazoTexto) {
      const dataPrazo = new Date(prazoTexto);

      if (Number.isNaN(dataPrazo.getTime())) {
        return respostaErro("Data de prazo inválida.", 400);
      }

      prazo = dataPrazo.toISOString();
    }

    if (clienteId) {
      const { data: cliente, error: erroCliente } = await supabase
        .from("clients")
        .select("id")
        .eq("id", clienteId)
        .eq("tenant_id", tenantId)
        .maybeSingle();

      if (erroCliente || !cliente) {
        return respostaErro(
          "O cliente selecionado não existe ou não pertence à sua empresa.",
          400
        );
      }
    }

    const arquivoPrincipal = formData.get("mainFile");
    const anexos = formData.getAll("annexes");

    const principal =
      arquivoPrincipal instanceof File && arquivoPrincipal.size > 0
        ? arquivoPrincipal
        : null;

    const arquivosAnexos = anexos.filter(
      (arquivo): arquivo is File =>
        arquivo instanceof File && arquivo.size > 0
    );

    if (arquivoPrincipal && !(arquivoPrincipal instanceof File)) {
      return respostaErro("Arquivo principal inválido.", 400);
    }

    if (anexos.length !== arquivosAnexos.length) {
      return respostaErro("Um ou mais anexos são inválidos.", 400);
    }

    if (principal) {
      const extPrincipal = obterExtensao(principal.name);
      if (!TIPOS_PERMITIDOS[extPrincipal]) {
        return respostaErro(
          "Documento principal inválido. Use PDF, DOC, DOCX, XLS ou XLSX (como a Seguro recebe no bid).",
          400
        );
      }
    }

    const arquivos = [
      ...(principal ? [{ arquivo: principal, principal: true }] : []),
      ...arquivosAnexos.map((arquivo) => ({
        arquivo,
        principal: false,
      })),
    ];

    if (arquivos.length > MAX_FILES) {
      return respostaErro(
        `Envie no máximo ${MAX_FILES} arquivos, incluindo o PDF principal.`,
        400
      );
    }

    const tamanhoTotal = arquivos.reduce(
      (total, item) => total + item.arquivo.size,
      0
    );

    if (tamanhoTotal > MAX_TOTAL_SIZE) {
      return respostaErro("O tamanho total dos arquivos excede 50 MB.", 400);
    }

    for (const item of arquivos) {
      const { arquivo } = item;
      const extensao = obterExtensao(arquivo.name);
      const tipo = TIPOS_PERMITIDOS[extensao];

      if (!tipo) {
        return respostaErro(
          `Formato não permitido: ${arquivo.name}. Use PDF, DOC, DOCX, XLS ou XLSX.`,
          400
        );
      }

      if (arquivo.size > MAX_FILE_SIZE) {
        return respostaErro(
          `O arquivo ${arquivo.name} excede o limite de 15 MB.`,
          400
        );
      }

      if (arquivo.size === 0) {
        return respostaErro(`O arquivo ${arquivo.name} está vazio.`, 400);
      }

      const buffer = Buffer.from(await arquivo.arrayBuffer());

      if (!validarAssinatura(buffer, tipo.assinatura)) {
        return respostaErro(
          `O conteúdo do arquivo ${arquivo.name} não corresponde ao formato informado.`,
          400
        );
      }
    }

    const { data: novoEdital, error: erroCadastro } = await supabase
      .from("bids")
      .insert({
        title: titulo,
        description: descricao || null,
        client_id: clienteId || null,
        status: status || "analise_inicial",
        estimated_value: valorEstimado,
        deadline: prazo,
        tenant_id: tenantId,
        user_id: user.id,
      })
      .select("id")
      .single();

    if (erroCadastro || !novoEdital) {
      console.error("Erro ao cadastrar edital:", erroCadastro);
      return respostaErro("Não foi possível cadastrar a oportunidade.", 500);
    }

    editalId = novoEdital.id;

    const documentosAnexos: {
      bid_id: string;
      tenant_id: string;
      file_name: string;
      file_path: string;
      file_type: string;
    }[] = [];

    let caminhoPrincipal: string | null = null;

    for (const item of arquivos) {
      const { arquivo } = item;
      const extensao = obterExtensao(arquivo.name);
      const tipo = TIPOS_PERMITIDOS[extensao];
      const nomeSeguro = limparNomeArquivo(arquivo.name);
      const caminho = `${tenantId}/${editalId}/${randomUUID()}_${nomeSeguro}`;
      const buffer = Buffer.from(await arquivo.arrayBuffer());

      const { error: erroUpload } = await supabase.storage
        .from(BUCKET)
        .upload(caminho, buffer, {
          contentType: tipo.mime,
          upsert: false,
        });

      if (erroUpload) {
        console.error("Erro no upload:", erroUpload);
        throw new Error(`Falha ao enviar o arquivo ${arquivo.name}.`);
      }

      arquivosEnviados.push(caminho);

      if (item.principal) {
        caminhoPrincipal = caminho;
      } else {
        documentosAnexos.push({
  bid_id: novoEdital.id,
          tenant_id: tenantId,
          file_name: arquivo.name,
          file_path: caminho,
          file_type: tipo.mime,
        });
      }
    }

    if (documentosAnexos.length > 0) {
      const { error: erroAnexos } = await supabase
        .from("bid_documents")
        .insert(documentosAnexos);

      if (erroAnexos) {
        console.error("Erro ao registrar anexos:", erroAnexos);
        throw new Error("Não foi possível registrar os documentos anexos.");
      }
    }

    const { error: erroAtualizacao } = await supabase
      .from("bids")
      .update({
        file_path: caminhoPrincipal,
        pdf_url: caminhoPrincipal,
      })
      .eq("id", editalId)
      .eq("tenant_id", tenantId);

    if (erroAtualizacao) {
      console.error("Erro ao atualizar caminho do PDF:", erroAtualizacao);
      throw new Error(
        "Não foi possível vincular o documento principal à oportunidade."
      );
    }

    return NextResponse.json(
      {
        success: true,
        editalId,
        message: "Oportunidade cadastrada e documentos enviados com sucesso.",
        quantidadeAnexos: documentosAnexos.length,
      },
      { status: 201 }
    );
  } catch (erro: unknown) {
    console.error("Erro na criação do edital:", erro);

    await desfazerOperacao();

    const mensagem =
      erro instanceof Error
        ? erro.message
        : "Ocorreu um erro ao cadastrar a oportunidade.";

    return respostaErro(mensagem, 500);
  }
}

async function criarSupabase() {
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
}
