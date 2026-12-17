import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import {
  calcularLinhaItem,
  extrairItensSalvos,
  normalizarItem,
  normalizarPeriodicidade,
  totaisItens,
} from "@/lib/dimensionamento";
import { extrairBriefingSalvo, normalizarBriefingComercial } from "@/lib/briefing-comercial";
import { calcularPrecoComercialMensal, itensBaseFormacao } from "@/lib/formacao-comercial";
import { listarPacoteResumo } from "@/lib/resumo-bid-documentos";
import type {
  ResumoBidCamposCadastro,
  ResumoBidCustos,
  ResumoBidResposta,
  ResumoBidRevisao,
  ResumoBidSnapshot,
} from "@/lib/resumo-bid";

export class ErroResumo extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export const UUID_RESUMO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_ACHADO = /^[a-z0-9_-]{1,120}$/i;
const REVISAO_VAZIA: ResumoBidResposta["revisao"] = {
  revision: 0,
  dados: { itens: {}, decisao: null },
};

type AcessoResumo = {
  supabase: SupabaseClient;
  bidId: string;
  tenantId: string;
  userId: string;
};

type ExecucaoResumo = {
  id: string;
  status: "running" | "published" | "failed";
  error: string | null;
  finished_at: string | null;
  lease_expires_at: string | null;
  snapshot?: ResumoBidSnapshot | null;
  package_signature?: string | null;
};

function ehRegistro(valor: unknown): valor is Record<string, unknown> {
  return Boolean(valor && typeof valor === "object" && !Array.isArray(valor));
}

export function schemaResumoIndisponivel(error: { code?: string } | null) {
  return error?.code === "42P01" || error?.code === "PGRST205" ||
    error?.code === "42883" || error?.code === "PGRST202";
}

export function exigirSchemaResumo(error: { code?: string } | null) {
  if (schemaResumoIndisponivel(error)) {
    throw new ErroResumo("A geração do resumo estará disponível após a atualização do banco de dados.", 503);
  }
  if (error) throw error;
}

export async function autorizarResumo(bidId: string): Promise<AcessoResumo> {
  if (!UUID_RESUMO.test(bidId)) throw new ErroResumo("Oportunidade não encontrada.", 404);

  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (values) => {
          for (const { name, value, options } of values) cookieStore.set(name, value, options);
        },
      },
    }
  );
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new ErroResumo("Sessão inválida.", 401);

  const { data: bid, error: bidError } = await supabase
    .from("bids")
    .select("id, tenant_id")
    .eq("id", bidId)
    .maybeSingle();
  if (bidError) throw bidError;
  if (!bid?.tenant_id) throw new ErroResumo("Oportunidade não encontrada.", 404);

  const { data: membro, error: memberError } = await supabase
    .from("tenant_members")
    .select("tenant_id")
    .eq("tenant_id", bid.tenant_id)
    .eq("user_id", user.id)
    .limit(1)
    .maybeSingle();
  if (memberError) throw memberError;
  if (!membro) throw new ErroResumo("Oportunidade não encontrada.", 404);

  return { supabase, bidId: bid.id, tenantId: membro.tenant_id, userId: user.id };
}

export function clienteServidorResumo() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new ErroResumo("A geração do resumo está temporariamente indisponível.", 503);
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function prazoValido(valor: unknown): valor is string {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const data = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(data.valueOf()) && data.toISOString().startsWith(`${valor}T`);
}

export function lerDadosRevisao(valor: unknown): ResumoBidRevisao | null {
  if (!ehRegistro(valor) || !ehRegistro(valor.itens)) return null;
  const entradas = Object.entries(valor.itens);
  if (entradas.length > 500) return null;

  const itens: ResumoBidRevisao["itens"] = Object.create(null);
  for (const [id, item] of entradas) {
    if (!ID_ACHADO.test(id) || id === "__proto__" || !ehRegistro(item)) return null;
    const { avaliacao, estado, responsavel, prazo, pergunta } = item;
    if (avaliacao !== "a_verificar" && avaliacao !== "atende" && avaliacao !== "nao_atende") return null;
    if (estado !== "aberta" && estado !== "em_andamento" && estado !== "concluida") return null;
    if (typeof responsavel !== "string" || responsavel.length > 120) return null;
    if (prazo !== null && !prazoValido(prazo)) return null;
    if (typeof pergunta !== "string" || pergunta.length > 1200) return null;

    itens[id] = { avaliacao, estado, responsavel: responsavel.trim(), prazo, pergunta: pergunta.trim() };
  }

  if (valor.decisao === null) return { itens, decisao: null };
  if (!ehRegistro(valor.decisao)) return null;
  const { valor: decisao, versaoId, justificativa } = valor.decisao;
  if (decisao !== "go" && decisao !== "no_go") return null;
  if (typeof versaoId !== "string" || !UUID_RESUMO.test(versaoId)) return null;
  if (typeof justificativa !== "string" || justificativa.length > 1800) return null;

  return { itens, decisao: { valor: decisao, versaoId, justificativa: justificativa.trim() } };
}

function percentual(valor: unknown) {
  if (valor === null || valor === undefined || valor === "") return null;
  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 && numero < 100 ? numero : null;
}

function custosSalvos(itensSalvos: unknown, params: unknown): ResumoBidCustos | null {
  const itens = extrairItensSalvos(itensSalvos);
  if (!itens.length) return null;

  const itensComPeriodicidade = itens.filter((item) =>
    String(item.periodicidade ?? "").toUpperCase() === normalizarPeriodicidade(item.periodicidade)
  ).map(normalizarItem);

  const base = itensBaseFormacao(itensComPeriodicidade);
  const totais = totaisItens(base);
  const linhas = base.map((item) => ({
    ...calcularLinhaItem(item),
    periodicidade: normalizarPeriodicidade(item.periodicidade),
  }));
  const resultados = itens.map(calcularLinhaItem);
  const custoMensal = linhas.some((linha) => linha.custoMensal !== null) ? totais.mensal : null;
  const despesas = ehRegistro(params) ? percentual(params.despesas_adm_pct) : null;
  const impostos = ehRegistro(params) ? percentual(params.impostos_pct) : null;
  const lucro = ehRegistro(params) ? percentual(params.lucro_pct) : null;
  const precoComercial = custoMensal !== null && despesas !== null && impostos !== null && lucro !== null &&
    despesas + impostos + lucro < 100
    ? calcularPrecoComercialMensal(itensComPeriodicidade, {
        despesas_adm_pct: despesas,
        impostos_pct: impostos,
        lucro_pct: lucro,
      }).preco_comercial_mensal
    : null;

  return {
    custoMensal,
    gastoUnico: linhas.some((linha) => linha.periodicidade === "UNICO" && linha.subtotal !== null)
      ? totais.unico : null,
    sobDemanda: linhas.some((linha) => linha.periodicidade === "POR_DEMANDA" && linha.subtotal !== null)
      ? totais.porDemanda : null,
    precoComercial,
    itensSemPreco: resultados.filter((linha) => linha.precoUnitario === null).length,
    itensSemQuantidade: resultados.filter((linha) => linha.quantidade === null).length,
    provisorio: itensComPeriodicidade.length !== itens.length || resultados.some((linha) => linha.pendente) ||
      !ehRegistro(params) || params.status !== "confirmed",
  };
}

async function buscarDimensionamento({ supabase, bidId, tenantId }: AcessoResumo) {
  return supabase.from("edital_dimensionamentos")
    .select("itens,resumo_escopo").eq("edital_id", bidId).eq("tenant_id", tenantId).maybeSingle();
}

export async function temResumoLegado(acesso: AcessoResumo) {
  const { data, error } = await buscarDimensionamento(acesso);
  if (error) throw error;
  return Boolean(extrairBriefingSalvo(data?.itens) || data?.resumo_escopo?.trim());
}

export async function preencherCadastroInicialDoResumo(
  servidor: SupabaseClient,
  { bidId, tenantId }: AcessoResumo,
  runId: string,
  campos?: ResumoBidCamposCadastro,
) {
  if (!campos?.valorEstimado && !campos?.dataLimite) return true;

  const { data: primeiro, error } = await servidor.from("bid_resumo_runs")
    .select("id").eq("bid_id", bidId).eq("tenant_id", tenantId).eq("status", "published")
    .order("finished_at").order("id").limit(1).maybeSingle();
  if (error) {
    console.error("Falha ao conferir o primeiro resumo para completar o cadastro", error.code);
    return false;
  }
  if (primeiro?.id !== runId) return true;

  const atualizacoes = {
    estimated_value: campos.valorEstimado?.valor,
    deadline: campos.dataLimite?.data,
  };
  let gravou = true;
  for (const [campo, valor] of Object.entries(atualizacoes)) {
    if (valor === undefined) continue;
    // O filtro também protege uma edição feita enquanto a IA analisava os documentos.
    const { error: erroCadastro } = await servidor.from("bids").update({ [campo]: valor })
      .eq("id", bidId).eq("tenant_id", tenantId).is(campo, null);
    if (erroCadastro) {
      console.error("Falha ao completar campo do cadastro pelo resumo", campo, erroCadastro.code);
      gravou = false;
    }
  }
  return gravou;
}

export async function carregarRespostaResumo(acesso: AcessoResumo): Promise<ResumoBidResposta> {
  const { supabase, bidId, tenantId } = acesso;
  const [publicado, ultimaExecucao, revisao, dimensionamento, pricing, cadastro] = await Promise.all([
    supabase.from("bid_resumo_runs")
      .select("id,status,error,finished_at,lease_expires_at,snapshot,package_signature")
      .eq("bid_id", bidId).eq("tenant_id", tenantId).eq("status", "published")
      .order("finished_at", { ascending: false }).limit(1).maybeSingle<ExecucaoResumo>(),
    supabase.from("bid_resumo_runs").select("id,status,error,finished_at,lease_expires_at")
      .eq("bid_id", bidId).eq("tenant_id", tenantId).order("started_at", { ascending: false })
      .limit(1).maybeSingle<ExecucaoResumo>(),
    supabase.from("bid_resumo_reviews").select("review,revision")
      .eq("bid_id", bidId).eq("tenant_id", tenantId).maybeSingle(),
    buscarDimensionamento(acesso),
    supabase.from("bid_pricing_params").select("despesas_adm_pct,impostos_pct,lucro_pct,status")
      .eq("bid_id", bidId).eq("tenant_id", tenantId).maybeSingle(),
    supabase.from("bids").select("estimated_value,deadline")
      .eq("id", bidId).eq("tenant_id", tenantId).single(),
  ]);

  const indisponivel = [publicado.error, ultimaExecucao.error, revisao.error].some(schemaResumoIndisponivel);
  for (const { error } of [publicado, ultimaExecucao, revisao]) {
    if (error && !schemaResumoIndisponivel(error)) throw error;
  }
  if (dimensionamento.error) throw dimensionamento.error;
  if (pricing.error && !schemaResumoIndisponivel(pricing.error)) throw pricing.error;
  if (cadastro.error) throw cadastro.error;

  const run = publicado.data;
  const versao = run?.snapshot && run.finished_at && run.package_signature
    ? { id: run.id, geradoEm: run.finished_at, assinatura: run.package_signature, resumo: run.snapshot }
    : null;
  const pacote = versao ? await listarPacoteResumo(supabase, bidId, tenantId) : null;

  const ultima = ultimaExecucao.data;
  const expirada = ultima?.status === "running" && ultima.lease_expires_at !== null &&
    Date.parse(ultima.lease_expires_at) <= Date.now();
  const execucao = ultima ? {
    id: ultima.id,
    estado: expirada ? "failed" as const : ultima.status,
    erro: expirada ? "A geração excedeu o tempo limite. Você pode tentar novamente." : ultima.error,
  } : null;

  const dados = lerDadosRevisao(revisao.data?.review);
  return {
    success: true,
    cadastro: {
      valorEstimado: cadastro.data.estimated_value == null ? null : Number(cadastro.data.estimated_value),
      prazo: cadastro.data.deadline ?? null,
    },
    versao,
    execucao,
    desatualizado: Boolean(versao && versao.assinatura !== pacote?.assinatura),
    legado: versao ? null : extrairBriefingSalvo(dimensionamento.data?.itens) ||
      normalizarBriefingComercial({ objeto: dimensionamento.data?.resumo_escopo }),
    revisao: dados && revisao.data ? { revision: revisao.data.revision, dados } : REVISAO_VAZIA,
    custos: custosSalvos(dimensionamento.data?.itens, pricing.data),
    ...(indisponivel ? { indisponivel: true } : {}),
  };
}
