"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import Nav from "@/components/Nav";
import PlanilhaDimensionamento from "@/components/PlanilhaDimensionamento";
import BidPricingParamsPanel from "@/components/BidPricingParams";
import VolumetriaPanel from "@/components/VolumetriaPanel";
import PainelResumoBid from "@/components/resumo-bid/Painel";
import ChatEditalPanel from "@/components/ChatEditalPanel";
import DadosCadastroBid from "@/components/DadosCadastroBid";
import SumarioOportunidade from "@/components/SumarioOportunidade";
import type { CadastroBid, ResumoBidCamposCadastro } from "@/lib/resumo-bid";
import styles from "./oportunidade.module.css";
import {
  BID_ABAS,
  parseBidAba,
  type BidAbaId,
} from "@/lib/bid-workflow";
import { destacarElemento } from "@/lib/destacar-elemento";

type BidDetail = {
  id: string;
  title: string;
  status: string;
  estimated_value: number | null;
  deadline: string | null;
  file_path?: string | null;
  pdf_url?: string | null;
  client_id?: string | null;
  checklist?: unknown;
  decision?: string | null;
};

type BidDocument = {
  id: string;
  bid_id: string;
  file_name: string;
  file_path: string;
  file_type: string;
  created_at: string;
};

type PainelLateral = "assistente" | "sumario";

const MEDIA_DESKTOP = "(min-width: 72rem)";
const DADOS_BID = { id: "dados-bid", label: "Dados da oportunidade" };
const TOPICOS = {
  resumo: [
    DADOS_BID,
    { id: "analise-bid", label: "Análise do BID" },
    { id: "decidir-bid", label: "O que decidir primeiro" },
    { id: "agenda-bid", label: "Agenda do BID" },
    { id: "conflitos-bid", label: "Divergências entre documentos" },
    { id: "checklist-bid", label: "Checklist de participação" },
    { id: "pendencias-bid", label: "Dúvidas e riscos" },
    { id: "escopo-bid", label: "Escopo, volumetria e oportunidades" },
    { id: "cobertura-bid", label: "Cobertura dos documentos" },
    { id: "resumo-anterior-bid", label: "Resumo anterior" },
    { id: "estimativas-bid", label: "Dimensionamento e estimativas" },
    { id: "secao-documentos", label: "Documentos da oportunidade" },
  ],
  dimensionamento: [
    DADOS_BID,
    { id: "params-precificacao", label: "Premissas e parâmetros de precificação" },
    { id: "planilha-dimensionamento", label: "Planilha de dimensionamento" },
    { id: "volumetria-bid", label: "Volumetria e planilha aberta" },
  ],
  proposta: [DADOS_BID, { id: "proposta-bid", label: "Proposta comercial e técnica" }],
} satisfies Record<BidAbaId, { id: string; label: string }[]>;

function observarDesktop(atualizar: () => void) {
  const tela = window.matchMedia(MEDIA_DESKTOP);
  tela.addEventListener("change", atualizar);
  return () => tela.removeEventListener("change", atualizar);
}

function estaNoDesktop() {
  return window.matchMedia(MEDIA_DESKTOP).matches;
}

export default function EditalDetailPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const supabase = createClient();

  const [bid, setBid] = useState<BidDetail | null>(null);
  const [documents, setDocuments] = useState<BidDocument[]>([]);
  const [clientName, setClientName] = useState<string>("Cliente não informado");
  const [loading, setLoading] = useState(true);
  const [documentsError, setDocumentsError] = useState("");
  const [escolhaPainel, setEscolhaPainel] = useState<PainelLateral | null>();
  const [topicoAtivo, setTopicoAtivo] = useState<string | null>(null);
  const desktop = useSyncExternalStore(observarDesktop, estaNoDesktop, () => false);
  const painel = escolhaPainel === undefined ? (desktop ? "assistente" : null) : escolhaPainel;
  const modal = !desktop && painel !== null;
  const temBid = Boolean(bid);
  const lateralRef = useRef<HTMLDivElement>(null);
  const assistenteRef = useRef<HTMLButtonElement>(null);
  const sumarioRef = useRef<HTMLButtonElement>(null);
  const conteudoRef = useRef<HTMLElement>(null);
  const cabecalhoRef = useRef<HTMLDivElement>(null);
  const indoParaTopico = useRef(false);
  const [briefingContext, setBriefingContext] = useState("");
  const [sugestoesCadastro, setSugestoesCadastro] = useState<{ bidId: string; dados: ResumoBidCamposCadastro | null } | null>(null);
  const cadastroEditado = useRef<{ bidId: string; campos: Partial<CadastroBid> } | null>(null);
  const [pricingHint, setPricingHint] = useState<{
    uf?: string | null;
    cct?: string | null;
    status?: string | null;
    da?: number | null;
    impostos?: number | null;
    lucro?: number | null;
  } | null>(null);
  const [cctConfirmada, setCctConfirmada] = useState(false);
  const aba = parseBidAba(searchParams.get("aba"));

  const rawId = params?.id;
  const editalId = Array.isArray(rawId) ? rawId[0] : rawId;

  const receberCadastroDoResumo = useCallback((dados: CadastroBid, sugestoes: ResumoBidCamposCadastro | null) => {
    if (!editalId) return;
    setSugestoesCadastro({ bidId: editalId, dados: sugestoes });
    const alteracoes = cadastroEditado.current?.bidId === editalId ? cadastroEditado.current.campos : {};
    setBid((atual) => {
      if (!atual || atual.id !== editalId) return atual;
      const valor = alteracoes.valorEstimado !== undefined ? atual.estimated_value : dados.valorEstimado;
      const prazo = alteracoes.prazo !== undefined ? atual.deadline : dados.prazo;
      if (valor === atual.estimated_value && prazo === atual.deadline) return atual;
      return { ...atual, estimated_value: valor, deadline: prazo };
    });
  }, [editalId]);

  function concluirEdicaoCadastro(dados: CadastroBid, alteracoes: Partial<CadastroBid>) {
    if (!editalId) return;
    const anteriores = cadastroEditado.current?.bidId === editalId ? cadastroEditado.current.campos : {};
    cadastroEditado.current = { bidId: editalId, campos: { ...anteriores, ...alteracoes } };
    setBid((atual) => atual?.id === editalId ? { ...atual, estimated_value: dados.valorEstimado, deadline: dados.prazo } : atual);
  }

  useEffect(() => {
    function lerTopico() {
      setTopicoAtivo(window.location.hash.slice(1) || null);
    }
    lerTopico();
    window.addEventListener("hashchange", lerTopico);
    return () => window.removeEventListener("hashchange", lerTopico);
  }, []);

  useEffect(() => {
    const lateral = lateralRef.current;
    if (!modal || loading || !temBid || !lateral) return;

    const acionador = (painel === "assistente" ? assistenteRef : sumarioRef).current;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    lateral.focus({ preventScroll: true });

    function aoTeclar(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setEscolhaPainel(null);
      }
      if (event.key !== "Tab" || !lateral) return;
      const itens = Array.from(lateral.querySelectorAll<HTMLElement>(
        "[data-visivel='true'] :is(button:not(:disabled), a[href], textarea:not(:disabled), [tabindex='0'])",
      ));
      const primeiro = itens[0];
      const ultimo = itens.at(-1);
      if (!primeiro || !ultimo) return;
      const ativo = document.activeElement;
      if (event.shiftKey && (ativo === primeiro || ativo === lateral || !lateral.contains(ativo))) {
        event.preventDefault();
        ultimo.focus();
      } else if (!event.shiftKey && (ativo === ultimo || !lateral.contains(ativo))) {
        event.preventDefault();
        primeiro.focus();
      }
    }

    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", aoTeclar);
      if (!indoParaTopico.current) acionador?.focus({ preventScroll: true });
      indoParaTopico.current = false;
    };
  }, [loading, modal, painel, temBid]);

  function alternarPainel(proximo: PainelLateral) {
    setEscolhaPainel(painel === proximo ? null : proximo);
  }

  function fecharPainel() {
    if (desktop) (painel === "assistente" ? assistenteRef : sumarioRef).current?.focus({ preventScroll: true });
    setEscolhaPainel(null);
  }

  function navegarParaTopico(id: string) {
    const destino = document.getElementById(id);
    if (!destino || !conteudoRef.current?.contains(destino)) return;
    if (modal) {
      indoParaTopico.current = true;
      setEscolhaPainel(null);
    }

    const url = new URL(window.location.href);
    if (url.hash !== `#${id}`) {
      url.hash = id;
      window.history.pushState(null, "", url);
    }
    setTopicoAtivo(id);
    window.requestAnimationFrame(() => {
      destino.focus({ preventScroll: true });
      destacarElemento(destino);
      const alturaCabecalho = cabecalhoRef.current?.getBoundingClientRect().height ?? 0;
      const top = window.scrollY + destino.getBoundingClientRect().top - alturaCabecalho - 12;
      const reduzirMovimento = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.scrollTo({ top, behavior: reduzirMovimento ? "instant" : "smooth" });
    });
  }

  useEffect(() => {
    async function fetchBidData() {
      if (!editalId) {
        setLoading(false);
        return;
      }

      setLoading(true);
      setDocumentsError("");

      try {
        const { data: bidData, error } = await supabase
          .from("bids")
          .select("*")
          .eq("id", editalId)
          .single();

        if (error || !bidData) {
          console.error("Erro ao carregar edital:", error);
          setLoading(false);
          return;
        }

        setBid(bidData as BidDetail);

        if (bidData.client_id) {
          const { data: clientData } = await supabase
            .from("clients")
            .select("name")
            .eq("id", bidData.client_id)
            .single();

          if (clientData?.name) {
            setClientName(clientData.name);
          }
        }

        const { data: documentsData, error: documentsFetchError } =
          await supabase
            .from("bid_documents")
            .select("id, bid_id, file_name, file_path, file_type, created_at")
            .eq("bid_id", editalId)
            .order("created_at", { ascending: true });

        if (documentsFetchError) {
          console.error("Erro ao carregar anexos:", documentsFetchError);
          setDocumentsError(
            "Não foi possível carregar os anexos desta oportunidade."
          );
        } else {
          setDocuments((documentsData || []) as BidDocument[]);
        }

        const { data: pricing } = await supabase
          .from("bid_pricing_params")
          .select(
            "status, uf, cct_id, despesas_adm_pct, impostos_pct, lucro_pct, collective_agreements(name)"
          )
          .eq("bid_id", editalId)
          .maybeSingle();
        setCctConfirmada(pricing?.status === "confirmed");
        if (pricing) {
          const cctRel = pricing.collective_agreements as
            | { name?: string }
            | { name?: string }[]
            | null;
          const cctNome = Array.isArray(cctRel)
            ? cctRel[0]?.name
            : cctRel?.name;
          setPricingHint({
            uf: pricing.uf,
            cct: cctNome || pricing.cct_id,
            status: pricing.status,
            da: pricing.despesas_adm_pct,
            impostos: pricing.impostos_pct,
            lucro: pricing.lucro_pct,
          });
        }
      } catch (err) {
        console.error("Erro inesperado:", err);
      } finally {
        setLoading(false);
      }
    }

    void fetchBidData();
  }, [editalId, supabase]);

  useEffect(() => {
    const onPricing = () => {
      if (!editalId) return;
      void (async () => {
        const { data: pricing } = await supabase
          .from("bid_pricing_params")
          .select(
            "status, uf, cct_id, despesas_adm_pct, impostos_pct, lucro_pct, collective_agreements(name)"
          )
          .eq("bid_id", editalId)
          .maybeSingle();
        setCctConfirmada(pricing?.status === "confirmed");
        if (pricing) {
          const cctRel = pricing.collective_agreements as
            | { name?: string }
            | { name?: string }[]
            | null;
          const cctNome = Array.isArray(cctRel)
            ? cctRel[0]?.name
            : cctRel?.name;
          setPricingHint({
            uf: pricing.uf,
            cct: cctNome || pricing.cct_id,
            status: pricing.status,
            da: pricing.despesas_adm_pct,
            impostos: pricing.impostos_pct,
            lucro: pricing.lucro_pct,
          });
        }
      })();
    };
    window.addEventListener("bidmaster:pricing-params", onPricing);
    return () =>
      window.removeEventListener("bidmaster:pricing-params", onPricing);
  }, [editalId, supabase]);

  const irParaAba = (next: BidAbaId) => {
    const endereco = new URL(window.location.href);
    endereco.searchParams.set("aba", next);
    if (next !== aba) {
      endereco.hash = "";
      setTopicoAtivo(null);
    }
    window.history.replaceState(null, "", endereco);
  };

  const abrirDocumento = (documentId: string, download = false) => {
    if (!editalId) return;

    const url =
      `/api/editais/${encodeURIComponent(editalId)}/documentos/` +
      `${encodeURIComponent(documentId)}` +
      (download ? "?download=true" : "");

    window.open(url, "_blank", "noopener,noreferrer");
  };

  const abrirPdfPrincipal = () => {
    if (!editalId || !bid) return;
    window.open(
      `/api/editais/${encodeURIComponent(editalId)}/documentos/principal`,
      "_blank",
      "noopener,noreferrer"
    );
  };

  const formatarTamanhoNome = (nome: string) => {
    const extensao = nome.split(".").pop()?.toUpperCase() || "ARQUIVO";
    return extensao;
  };

  if (loading) {
    return (
      <div className={`${styles.layout} bg-slate-100 transition-colors dark:bg-slate-950`}>
        <div className={styles.navegacao}><Nav /></div>
        <main className="flex-1 p-8 font-medium text-slate-500 dark:text-slate-400">
          Carregando detalhes da oportunidade...
        </main>
      </div>
    );
  }

  if (!bid) {
    return (
      <div className={`${styles.layout} bg-slate-100 transition-colors dark:bg-slate-950`}>
        <div className={styles.navegacao}><Nav /></div>
        <main className="flex-1 p-8">
          <p className="font-semibold text-red-600 dark:text-red-400">
            Oportunidade não encontrada.
          </p>
          <Link
            href="/oportunidades"
            className="mt-4 inline-block text-blue-600 dark:text-blue-400 hover:underline"
          >
            ← Voltar para a lista
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className={`${styles.layout} bg-slate-100 font-sans text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100`}>
      <div className={styles.navegacao} inert={modal}><Nav /></div>

      <main ref={conteudoRef} inert={modal} className={`${styles.conteudo} space-y-6 px-4 pb-8 pt-3 sm:px-6 lg:px-8 lg:pb-10 xl:px-7 2xl:px-10`}>
        {/* Barra de workflow fixa — sempre visível no scroll */}
        <div ref={cabecalhoRef} className="sticky top-0 z-30 -mx-2 space-y-3 bg-slate-100/95 px-2 py-3 backdrop-blur-sm dark:bg-slate-950/95 sm:-mx-0 sm:px-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              href="/oportunidades"
              className="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline"
            >
              ← Voltar para a lista
            </Link>

            <div className="flex flex-wrap items-center gap-2">
              <button
                ref={sumarioRef}
                type="button"
                aria-haspopup={desktop ? undefined : "dialog"}
                aria-controls="sumario-oportunidade"
                aria-expanded={painel === "sumario"}
                onClick={() => alternarPainel("sumario")}
                className={styles.botaoPainel}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
                  <path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" />
                </svg>
                Sumário
              </button>
              <button
                ref={assistenteRef}
                type="button"
                aria-haspopup={desktop ? undefined : "dialog"}
                aria-controls="chat-oportunidade"
                aria-expanded={painel === "assistente"}
                onClick={() => alternarPainel("assistente")}
                className={`${styles.botaoPainel} ${styles.botaoAssistente}`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round">
                  <rect x="4" y="7" width="16" height="12" rx="4" />
                  <path d="M12 7V4M2.5 12v2m19-2v2" />
                  <circle className={styles.antena} cx="12" cy="3.3" r="1" fill="currentColor" stroke="none" />
                  <g className={styles.olhos} fill="currentColor" stroke="none">
                    <circle cx="9" cy="13" r="1.2" /><circle cx="15" cy="13" r="1.2" />
                  </g>
                </svg>
                Assistente
              </button>
              <span className="rounded-lg bg-slate-200 px-3 py-1 text-xs font-bold uppercase tracking-wider text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {bid.status.replace(/_/g, " ")}
              </span>
            </div>
          </div>

          <nav
            className="grid grid-cols-[1fr_1.5fr_1fr] gap-1 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"
            aria-label="Etapas da oportunidade"
          >
            {BID_ABAS.map((item, idx) => {
              const ativo = aba === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    irParaAba(item.id);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  aria-current={ativo ? "step" : undefined}
                  className={`flex min-w-0 flex-col rounded-xl px-2 py-2.5 text-left transition sm:px-4 ${
                    ativo
                      ? "bg-blue-600 text-white shadow-sm"
                      : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase opacity-90 sm:text-[11px] sm:tracking-wide">
                    {idx + 1}. {item.label}
                  </span>
                  <span
                    className={`hidden text-xs sm:block ${ativo ? "text-blue-100" : "text-slate-500 dark:text-slate-400"}`}
                  >
                    {item.hint}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <section id="dados-bid" tabIndex={-1} aria-label="Dados da oportunidade" className="scroll-mt-36 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:px-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-6">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                {clientName}
              </p>
              <h1 className="mt-0.5 text-lg font-extrabold leading-snug text-slate-950 dark:text-white sm:text-xl">
                {bid.title}
              </h1>
            </div>

            <DadosCadastroBid
              key={bid.id}
              bidId={bid.id}
              dados={{ valorEstimado: bid.estimated_value, prazo: bid.deadline }}
              sugestoes={sugestoesCadastro?.bidId === bid.id ? sugestoesCadastro.dados : null}
              onSalvo={concluirEdicaoCadastro}
            />
          </div>
        </section>

        {/* ——— ABA RESUMO ——— */}
        {aba === "resumo" && editalId && (
          <div className="min-w-0 space-y-6">
              <PainelResumoBid
                key={editalId}
                bidId={editalId}
                temDocumentos={Boolean(bid.file_path || bid.pdf_url || documents.length > 0)}
                primeiraAnalise={searchParams.get("primeira") === "1"}
                abrirDimensionamento={() => {
                  irParaAba("dimensionamento");
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                onBriefingChange={setBriefingContext}
                onCadastroChange={receberCadastroDoResumo}
              />

              <section
                id="secao-documentos"
                tabIndex={-1}
                aria-labelledby="documentos-title"
                className="scroll-mt-36 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <h2 id="documentos-title" className="text-lg font-bold text-slate-950 dark:text-white">
                    Documentos da oportunidade
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Pacote recebido (RFP, RFI, anexos) — o mesmo que a operação
                    usa.
                  </p>
                </div>

                {bid.file_path || bid.pdf_url ? (
                  <div className="flex flex-col justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900 dark:bg-blue-950/30 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold uppercase text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {formatarTamanhoNome(
                          (bid.file_path || bid.pdf_url || "DOC")
                            .split("/")
                            .pop()
                            ?.replace(
                              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_/i,
                              ""
                            ) || "DOC"
                        )}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          Documento principal
                        </p>
                        <p className="break-all text-xs text-slate-500 dark:text-slate-400">
                          {(bid.file_path || bid.pdf_url || "")
                            .split("/")
                            .pop()
                            ?.replace(
                              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}_/i,
                              ""
                            ) || "Arquivo principal"}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={abrirPdfPrincipal}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                    >
                      Abrir documento
                    </button>
                  </div>
                ) : (
                  <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    Nenhum documento principal anexado.
                  </p>
                )}

                {documentsError ? (
                  <p className="rounded-lg bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/30 dark:text-red-300">
                    {documentsError}
                  </p>
                ) : documents.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400">
                    Nenhum anexo complementar.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
                      Anexos ({documents.length})
                    </h3>
                    {documents.map((document) => (
                      <div
                        key={document.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800 sm:flex-row sm:items-center"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {formatarTamanhoNome(document.file_name)}
                          </span>
                          <div className="min-w-0">
                            <p className="break-all text-sm font-semibold text-slate-900 dark:text-white">
                              {document.file_name}
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Anexado em{" "}
                              {new Date(document.created_at).toLocaleDateString(
                                "pt-BR"
                              )}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => abrirDocumento(document.id)}
                            className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            Visualizar
                          </button>
                          <button
                            type="button"
                            onClick={() => abrirDocumento(document.id, true)}
                            className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                          >
                            Baixar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {pricingHint ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                      Parâmetros (somente leitura)
                    </h2>
                    <button
                      type="button"
                      onClick={() => {
                        irParaAba("dimensionamento");
                        window.setTimeout(() => {
                          document
                            .getElementById("params-precificacao")
                            ?.scrollIntoView({ behavior: "smooth" });
                        }, 120);
                      }}
                      className="text-sm font-semibold text-blue-600 underline dark:text-blue-400"
                    >
                      Editar no Dimensionamento
                    </button>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
                    <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      UF {pricingHint.uf || "—"}
                    </span>
                    <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      CCT {pricingHint.cct || "—"}
                    </span>
                    <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      DA {pricingHint.da ?? "—"}%
                    </span>
                    <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      Tributos {pricingHint.impostos ?? "—"}%
                    </span>
                    <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      Lucro {pricingHint.lucro ?? "—"}%
                    </span>
                    <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {pricingHint.status === "confirmed"
                        ? "Confirmado"
                        : pricingHint.status === "edited"
                          ? "Editado"
                          : "Sugerido"}
                    </span>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => irParaAba("dimensionamento")}
                  className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
                >
                  Ir para Dimensionamento
                </button>
                {!cctConfirmada ? (
                  <span className="self-center text-xs text-amber-700 dark:text-amber-300">
                    CCT ainda não confirmada — confirme nos parâmetros do
                    Dimensionamento.
                  </span>
                ) : null}
              </div>

              {(Array.isArray(bid.checklist) && bid.checklist.length > 0) || /^(go|no_go)$/i.test(bid.decision || bid.status || "") ? (
                <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm dark:border-slate-800 dark:bg-slate-900">
                  <summary className="cursor-pointer font-bold">Checklist e decisão anteriores</summary>
                  {/^(go|no_go)$/i.test(bid.decision || bid.status || "") ? (
                    <p className="mt-2">Decisão anterior: {(bid.decision || bid.status).toLowerCase() === "go" ? "Participar" : "Não participar"}</p>
                  ) : null}
                  {Array.isArray(bid.checklist) ? (
                    <ul className="mt-2 list-disc space-y-1 pl-4">
                      {bid.checklist.map((item, index) => typeof item?.texto === "string" ? (
                        <li key={index}>{item.ok === true ? "Atende" : "A verificar"} · {item.texto}</li>
                      ) : null)}
                    </ul>
                  ) : null}
                </details>
              ) : null}
          </div>
        )}

        {/* ——— ABA DIMENSIONAMENTO ——— */}
        {aba === "dimensionamento" && editalId && (
          <div className="space-y-6">
            {!cctConfirmada ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                CCT ainda não confirmada. O dimensionamento pode ficar
                provisório.{" "}
                <a
                  href="#params-precificacao"
                  className="font-semibold underline"
                >
                  Ir para parâmetros
                </a>
              </div>
            ) : null}

            <details
              id="params-precificacao"
              tabIndex={-1}
              open={!cctConfirmada}
              className="scroll-mt-28 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <summary className="cursor-pointer text-lg font-bold text-slate-950 dark:text-white">
                Premissas e parâmetros de precificação
              </summary>
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                Confirme CCT, encargos, DA, tributos e lucro antes de gerar o
                custo. Isso alimenta a planilha e a volumetria.
              </p>
              <div className="mt-4">
                <BidPricingParamsPanel bidId={editalId} />
              </div>
            </details>

            <section id="planilha-dimensionamento" tabIndex={-1} aria-label="Planilha de dimensionamento" className="scroll-mt-36">
              <PlanilhaDimensionamento
                editalId={editalId}
                tituloEdital={bid.title}
                valorEstimado={bid.estimated_value}
              />
            </section>

            <section id="volumetria-bid" tabIndex={-1} aria-labelledby="volumetria-titulo" className="scroll-mt-36 space-y-2">
              <h2 id="volumetria-titulo" className="text-lg font-bold text-slate-950 dark:text-white">
                Volumetria / planilha aberta
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Passos 2.1 e 2.2: confirme postos e gere o custo com CCT +
                encargos.
              </p>
              <VolumetriaPanel bidId={editalId} />
            </section>

            <button
              type="button"
              onClick={() => irParaAba("proposta")}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Ir para Proposta
            </button>
          </div>
        )}

        {/* ——— ABA PROPOSTA ——— */}
        {aba === "proposta" && editalId && (
          <section id="proposta-bid" tabIndex={-1} aria-labelledby="proposta-titulo" className="scroll-mt-36 space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 id="proposta-titulo" className="text-lg font-bold text-slate-950 dark:text-white">
              Proposta comercial e técnica
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Rascunhos no layout RESUMO Seguro (HTML + DOCX), a partir do
              dimensionamento e dos parâmetros confirmados.
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                href={`/oportunidades/${editalId}/proposta`}
                className="inline-flex rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Abrir workspace de proposta ?
              </Link>
              <button
                type="button"
                onClick={() => irParaAba("dimensionamento")}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:border-slate-600 dark:text-slate-200"
              >
                ← Voltar ao dimensionamento
              </button>
            </div>
          </section>
        )}
      </main>

      {editalId && (
        <div className={styles.lateral} data-aberto={painel !== null}>
          <div className={styles.fundoLateral} aria-hidden="true" onClick={fecharPainel} />
          <div
            ref={lateralRef}
            tabIndex={-1}
            role={modal ? "dialog" : undefined}
            aria-modal={modal || undefined}
            aria-label={modal ? (painel === "assistente" ? "Assistente da oportunidade" : "Sumário do BID") : undefined}
            className={styles.lateralInterna}
          >
            <aside id="chat-oportunidade" aria-label="Assistente da oportunidade" inert={painel !== "assistente"} data-visivel={painel === "assistente"} className={styles.painelLateral}>
              <ChatEditalPanel
                key={editalId}
                editalId={editalId}
                editalTitle={bid.title}
                briefingContext={briefingContext}
                onClose={fecharPainel}
                active={painel === "assistente"}
              />
            </aside>
            <aside id="sumario-oportunidade" aria-label="Sumário do BID" inert={painel !== "sumario"} data-visivel={painel === "sumario"} className={styles.painelLateral}>
              <SumarioOportunidade
                tituloEtapa={BID_ABAS.find((item) => item.id === aba)?.label ?? ""}
                topicos={TOPICOS[aba]}
                topicoAtivo={topicoAtivo}
                conteudoRef={conteudoRef}
                aberto={painel === "sumario"}
                onClose={fecharPainel}
                onNavegar={navegarParaTopico}
              />
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
