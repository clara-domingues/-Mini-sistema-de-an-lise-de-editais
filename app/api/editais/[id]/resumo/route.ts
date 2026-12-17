import {
  autorizarResumo,
  carregarRespostaResumo,
  clienteServidorResumo,
  ErroResumo,
  exigirSchemaResumo,
  lerDadosRevisao,
  preencherCadastroInicialDoResumo,
  temResumoLegado,
  UUID_RESUMO,
} from "@/lib/resumo-bid-server";
import { listarPacoteResumo } from "@/lib/resumo-bid-documentos";
import { gerarResumoBid } from "@/lib/resumo-bid-ia";
import type { ResumoBidResposta } from "@/lib/resumo-bid";

export const runtime = "nodejs";
export const maxDuration = 300;

type Ctx = { params: Promise<{ id: string }> };

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function respostaErro(erro: unknown) {
  if (erro instanceof ErroResumo) return json({ success: false, error: erro.message }, erro.status);
  console.error("Falha no resumo da oportunidade", erro instanceof Error ? erro.name : "banco de dados");
  return json({ success: false, error: "Não foi possível processar o resumo da oportunidade." }, 500);
}

async function lerCorpo(req: Request): Promise<Record<string, unknown>> {
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new ErroResumo("Dados da solicitação inválidos.", 400);
  }
  return body as Record<string, unknown>;
}

export async function GET(_req: Request, { params }: Ctx) {
  try {
    const acesso = await autorizarResumo((await params).id);
    return json(await carregarRespostaResumo(acesso));
  } catch (erro) {
    return respostaErro(erro);
  }
}

export async function POST(req: Request, { params }: Ctx) {
  try {
    const acesso = await autorizarResumo((await params).id);
    const { supabase, bidId, tenantId, userId } = acesso;
    const { requestId, automatico } = await lerCorpo(req);
    if (typeof requestId !== "string" || !UUID_RESUMO.test(requestId) ||
      (automatico !== undefined && typeof automatico !== "boolean")) {
      throw new ErroResumo("Identificador da geração inválido.", 400);
    }

    // O resumo antigo continua legível. Só uma solicitação explícita o substitui.
    if (automatico === true && await temResumoLegado(acesso)) {
      return json(await carregarRespostaResumo(acesso));
    }

    const pacote = await listarPacoteResumo(supabase, bidId, tenantId);
    if (!pacote?.arquivos.length) {
      throw new ErroResumo("Anexe os documentos da oportunidade antes de gerar o resumo.", 422);
    }
    if (!process.env.OPENAI_API_KEY?.trim()) {
      throw new ErroResumo("A análise por IA está temporariamente indisponível.", 503);
    }

    const servidor = clienteServidorResumo();
    const claim = await servidor.rpc("claim_bid_resumo", {
      p_bid_id: bidId,
      p_tenant_id: tenantId,
      p_user_id: userId,
      p_request_id: requestId,
      p_automatico: automatico === true,
    });
    exigirSchemaResumo(claim.error);
    if (claim.data?.state === "forbidden") throw new ErroResumo("Oportunidade não encontrada.", 404);
    if (claim.data?.state === "no_credit") throw new ErroResumo("Saldo insuficiente para gerar o resumo.", 402);
    if (claim.data?.state === "running") return json(await carregarRespostaResumo(acesso), 202);
    if (claim.data?.state === "published" || claim.data?.state === "failed") {
      return json(await carregarRespostaResumo(acesso));
    }
    if (claim.data?.state !== "claimed" || typeof claim.data.id !== "string") {
      throw new ErroResumo("Não foi possível iniciar a geração do resumo.", 500);
    }

    const runId = claim.data.id;
    let avisoCadastro: string | undefined;
    try {
      const snapshot = await gerarResumoBid(supabase, pacote);
      const temAnalise = snapshot.documentos.some((doc) => doc.analisados > 0) ||
        snapshot.achados.some((achado) => achado.fontes.length > 0);
      if (!temAnalise) {
        const avisos = snapshot.documentos.flatMap((doc) => doc.avisos.map((aviso) => `${doc.nome}: ${aviso}`));
        const detalhe = [...snapshot.avisos, ...avisos].filter(Boolean).slice(0, 3).join(" ").slice(0, 420);
        throw new ErroResumo(`Nenhum trecho pôde ser analisado. ${detalhe || "Confira os arquivos e tente novamente."}`, 422);
      }

      const atual = await listarPacoteResumo(supabase, bidId, tenantId);
      if (!atual || atual.assinatura !== pacote.assinatura) {
        throw new ErroResumo("Os documentos mudaram durante a geração. Gere um novo resumo com o pacote atualizado.", 409);
      }

      const publicado = await servidor.rpc("publish_bid_resumo", {
        p_run_id: runId,
        p_snapshot: snapshot,
        p_package_signature: pacote.assinatura,
      });
      exigirSchemaResumo(publicado.error);
      switch (publicado.data?.state) {
        case "published":
          if (!(await preencherCadastroInicialDoResumo(servidor, acesso, runId, snapshot.camposCadastro).catch(() => false))) {
            avisoCadastro = "O resumo foi salvo. Confira e salve manualmente o valor estimado ou o prazo que faltou no cadastro.";
          }
          break;
        case "no_credit":
          throw new ErroResumo("O saldo acabou durante a geração. A última versão foi preservada.", 402);
        case "expired":
          throw new ErroResumo("A geração excedeu o tempo limite. Tente novamente.", 409);
        case "forbidden":
          throw new ErroResumo("Oportunidade não encontrada.", 404);
        default:
          throw new ErroResumo("A geração falhou. A última versão foi preservada.", 502);
      }
    } catch (erro) {
      const mensagem = erro instanceof ErroResumo
        ? erro.message
        : "A análise não foi concluída. Tente novamente em instantes.";
      const { error: erroRegistro } = await servidor.from("bid_resumo_runs").update({
        status: "failed",
        error: mensagem,
        finished_at: new Date().toISOString(),
      }).eq("id", runId).eq("bid_id", bidId).eq("tenant_id", tenantId).eq("status", "running");
      if (erroRegistro) console.error("Falha ao encerrar execução de resumo", erroRegistro.code);
      if (!(erro instanceof ErroResumo)) console.error("Falha na geração do resumo", erro instanceof Error ? erro.name : "banco de dados");
      throw new ErroResumo(mensagem, erro instanceof ErroResumo ? erro.status : 502);
    }

    const resultado = await carregarRespostaResumo(acesso);
    return json(avisoCadastro ? { ...resultado, avisoCadastro } : resultado);
  } catch (erro) {
    return respostaErro(erro);
  }
}

function versaoEmConflito(revisao: ResumoBidResposta["revisao"], error: string) {
  return json({ success: false, error, revisao }, 409);
}

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const acesso = await autorizarResumo((await params).id);
    const { bidId, tenantId } = acesso;
    const { revision, versaoId, dados } = await lerCorpo(req);
    const nova = lerDadosRevisao(dados);
    if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 ||
      typeof versaoId !== "string" || !UUID_RESUMO.test(versaoId) || !nova) {
      throw new ErroResumo("Dados da revisão inválidos.", 400);
    }

    const atual = await carregarRespostaResumo(acesso);
    if (atual.indisponivel) {
      throw new ErroResumo("A revisão do resumo estará disponível após a atualização do banco de dados.", 503);
    }
    if (!atual.versao || atual.versao.id !== versaoId || atual.desatualizado) {
      return versaoEmConflito(atual.revisao, "O resumo ou seus documentos mudaram. Atualize a análise antes de salvar.");
    }
    if (atual.revisao.revision !== revision) {
      return versaoEmConflito(atual.revisao, "A revisão foi atualizada por outra pessoa. Atualize a tela e revise suas alterações.");
    }

    if (nova.decisao && nova.decisao.versaoId !== versaoId) {
      const anterior = atual.revisao.dados.decisao;
      if (!anterior || nova.decisao.versaoId !== anterior.versaoId || nova.decisao.valor !== anterior.valor ||
        nova.decisao.justificativa !== anterior.justificativa) {
        return versaoEmConflito(atual.revisao, "A decisão precisa estar vinculada à versão atual do resumo.");
      }
    }

    const ids = new Set([
      ...atual.versao.resumo.achados.map(({ id }) => id),
      ...atual.versao.resumo.conflitos.map(({ id }) => id),
    ]);
    const anteriores = atual.revisao.dados.itens;
    const itens = { ...anteriores };
    for (const [id, item] of Object.entries(nova.itens)) {
      if (ids.has(id)) itens[id] = item;
      else if (!Object.hasOwn(anteriores, id)) {
        throw new ErroResumo("Um dos itens revisados não pertence à análise desta oportunidade.", 400);
      }
    }

    const revisao = lerDadosRevisao({ itens, decisao: nova.decisao });
    if (!revisao) throw new ErroResumo("A revisão excedeu o limite de itens desta oportunidade.", 422);

    const servidor = clienteServidorResumo();
    const update = { review: revisao, revision: revision + 1, updated_at: new Date().toISOString() };
    const escrita = revision === 0
      ? await servidor.from("bid_resumo_reviews").insert({ ...update, bid_id: bidId, tenant_id: tenantId })
        .select("revision").maybeSingle()
      : await servidor.from("bid_resumo_reviews").update(update)
        .eq("bid_id", bidId).eq("tenant_id", tenantId).eq("revision", revision).select("revision").maybeSingle();

    if (escrita.error?.code === "23505" || (!escrita.error && !escrita.data)) {
      const recente = await carregarRespostaResumo(acesso);
      return versaoEmConflito(recente.revisao, "A revisão foi atualizada por outra pessoa. Atualize a tela e revise suas alterações.");
    }
    exigirSchemaResumo(escrita.error);

    return json({ success: true, revisao: { revision: update.revision, dados: update.review } });
  } catch (erro) {
    return respostaErro(erro);
  }
}
