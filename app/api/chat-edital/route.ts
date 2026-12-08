
import { NextResponse } from "next/server";
import { ChatOpenAI } from "@langchain/openai";
import { PromptTemplate } from "@langchain/core/prompts";
import { StringOutputParser } from "@langchain/core/output_parsers";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId, deductAiCredit } from "@/lib/tenant";
import { carregarContextoEdital } from "@/lib/contexto-edital";

export const runtime = "nodejs";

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

    // 1. Validar sessão
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Sessão expirada. Faça login novamente." },
        { status: 401 }
      );
    }

    // 2. Validar dados recebidos
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Dados da solicitação inválidos." },
        { status: 400 }
      );
    }

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Dados da solicitação inválidos." },
        { status: 400 }
      );
    }

    const dados = body as Record<string, unknown>;

    const editalId =
      typeof dados.editalId === "string" ? dados.editalId.trim() : "";

    const question =
      typeof dados.question === "string" ? dados.question.trim() : "";

    if (!editalId) {
      return NextResponse.json(
        { error: "Não foi informado o edital da consulta." },
        { status: 400 }
      );
    }

    if (!question) {
      return NextResponse.json(
        { error: "Digite uma pergunta para a IA." },
        { status: 400 }
      );
    }

    if (question.length > 8000) {
      return NextResponse.json(
        { error: "A pergunta ultrapassa o limite permitido." },
        { status: 400 }
      );
    }

    // 3. Validar configuração da OpenAI
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "A chave OPENAI_API_KEY não foi encontrada nas configurações do servidor.",
        },
        { status: 500 }
      );
    }

    // 4. Identificar a empresa do usuário
    const tenantId = await getTenantId(supabase);

    if (!tenantId) {
      return NextResponse.json(
        {
          error:
            "Não foi possível identificar a empresa vinculada ao usuário.",
        },
        { status: 403 }
      );
    }

    // 5. Buscar o edital e extrair os documentos no servidor
    let dadosEdital;

    try {
      dadosEdital = await carregarContextoEdital(
        supabase,
        editalId,
        tenantId
      );
    } catch (error) {
      const mensagem =
        error instanceof Error
          ? error.message
          : "Não foi possível carregar os documentos do edital.";

      console.error("Erro ao carregar contexto do edital:", mensagem);

      const status = mensagem.includes(
        "Edital não encontrado ou sem permissão"
      )
        ? 404
        : 500;

      return NextResponse.json(
        { error: mensagem },
        { status }
      );
    }

    // 6. Consumir crédito somente após validar a solicitação
    const temCredito = await deductAiCredit(supabase, tenantId);

    if (!temCredito) {
      return NextResponse.json(
        {
          error:
            "Créditos de IA esgotados. Entre em contato com o suporte ou recarregue sua conta.",
        },
        { status: 403 }
      );
    }

    // 7. Preparar o modelo
    const model = new ChatOpenAI({
      modelName: "gpt-4o-mini",
      temperature: 0.2,
      openAIApiKey: apiKey,
    });

    const prompt = PromptTemplate.fromTemplate(`
Você é um assistente especialista em licitações públicas brasileiras do sistema BidMaster AI.

Sua tarefa é analisar o edital e seus documentos anexos e responder à pergunta do usuário de forma clara, precisa e objetiva.

REGRAS IMPORTANTES:
- Utilize o conteúdo dos documentos fornecidos como fonte principal.
- Considere o documento principal e todos os anexos que foram efetivamente extraídos.
- Não invente informações, datas, valores, exigências ou condições.
- Se uma informação não estiver presente nos documentos, informe que não foi localizada.
- Se houver avisos de leitura ou documentos não suportados, deixe claro que a análise pode estar incompleta.
- Não afirme que leu um documento cujo conteúdo não foi extraído.
- Quando possível, identifique o nome do documento em que encontrou a informação.
- Responda em Português do Brasil, com linguagem profissional e objetiva.

TÍTULO DO EDITAL:
{editalTitle}

CONTEÚDO EXTRAÍDO DOS DOCUMENTOS:
{documentContext}

AVISOS SOBRE A LEITURA DOS DOCUMENTOS:
{avisos}

PERGUNTA DO USUÁRIO:
{question}

RESPOSTA:
`);

    const chain = prompt.pipe(model).pipe(new StringOutputParser());

    const response = await chain.invoke({
      editalTitle: dadosEdital.titulo,
      documentContext:
        dadosEdital.contexto ||
        "Nenhum conteúdo textual foi extraído dos documentos.",
      avisos:
        dadosEdital.avisos.length > 0
          ? dadosEdital.avisos.join("\n")
          : "Nenhum aviso de leitura.",
      question,
    });

    return NextResponse.json({
      answer: response,
      documentos: {
        total: dadosEdital.quantidadeDocumentos,
        lidos: dadosEdital.quantidadeLidos,
        avisos: dadosEdital.avisos,
      },
    });
  } catch (error: unknown) {
    console.error("Erro na API chat-edital:", error);

    const mensagem =
      error instanceof Error
        ? error.message
        : "Erro desconhecido ao conectar à IA.";

    return NextResponse.json(
      { error: mensagem },
      { status: 500 }
    );
  }
}
