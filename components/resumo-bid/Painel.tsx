"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import BriefingComercialView from "@/components/BriefingComercial";
import { formatarBriefingParaChat } from "@/lib/briefing-comercial";
import type { CadastroBid, ResumoBidCamposCadastro, ResumoBidResposta } from "@/lib/resumo-bid";
import AnaliseEmAndamento from "./AnaliseEmAndamento";
import { AnaliseDocumental, CustosDoBid, painel, textoSecundario } from "./Detalhes";

type Props = {
  bidId: string;
  temDocumentos: boolean;
  primeiraAnalise: boolean;
  abrirDimensionamento: () => void;
  onBriefingChange: (texto: string) => void;
  onCadastroChange: (cadastro: CadastroBid, sugestoes: ResumoBidCamposCadastro | null) => void;
};

type Falha = { success: false; error?: string; revisao?: ResumoBidResposta["revisao"] };

async function lerResposta(response: Response): Promise<ResumoBidResposta | Falha> {
  try {
    return await response.json() as ResumoBidResposta | Falha;
  } catch {
    return { success: false, error: "O servidor não concluiu a solicitação. Tente novamente." };
  }
}

export default function PainelResumoBid({ bidId, temDocumentos, primeiraAnalise, abrirDimensionamento, onBriefingChange, onCadastroChange }: Props) {
  const [dados, setDados] = useState<ResumoBidResposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const requisicao = useRef<string | null>(null);
  const enviandoRef = useRef(false);
  const url = `/api/editais/${encodeURIComponent(bidId)}/resumo`;

  const aplicarDados = useCallback((proximos: ResumoBidResposta) => {
    setDados((atuais) => ({
      ...proximos,
      revisao: atuais && atuais.revisao.revision > proximos.revisao.revision ? atuais.revisao : proximos.revisao,
    }));
    onCadastroChange(proximos.cadastro, proximos.desatualizado ? null : proximos.versao?.resumo.camposCadastro ?? null);
  }, [onCadastroChange]);

  const carregar = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(url, { cache: "no-store", signal });
    const payload = await lerResposta(response);
    if (!response.ok || !payload.success) {
      throw new Error(!payload.success ? payload.error || "Não foi possível carregar o resumo." : "Não foi possível carregar o resumo.");
    }
    return payload;
  }, [url]);

  const gerar = useCallback(async (automatico: boolean) => {
    if (enviandoRef.current) return;
    enviandoRef.current = true;
    setEnviando(true);
    setErro("");
    try {
      requisicao.current ??= window.crypto.randomUUID();
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: requisicao.current, automatico }),
      });
      const payload = await lerResposta(response);
      if (response.status < 500) requisicao.current = null;
      if (!response.ok || !payload.success) {
        if (response.status >= 500) {
          try {
            const atualizado = await carregar();
            aplicarDados(atualizado);
            if (atualizado.execucao?.estado === "failed") requisicao.current = null;
          } catch { /* mantém último resultado exibido */ }
        }
        throw new Error(!payload.success ? payload.error || "Não foi possível gerar o resumo." : "Não foi possível gerar o resumo.");
      }
      aplicarDados(payload);
      if (response.status !== 202 && payload.execucao?.estado === "published") {
        window.dispatchEvent(new Event("ai_credit_used"));
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível gerar o resumo.");
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }, [aplicarDados, carregar, url]);

  useEffect(() => {
    const controller = new AbortController();
    void carregar(controller.signal).then((payload) => {
      if (controller.signal.aborted) return;
      aplicarDados(payload);
      setCarregando(false);
      if (!primeiraAnalise || payload.indisponivel) return;
      const endereco = new URL(window.location.href);
      endereco.searchParams.delete("primeira");
      window.history.replaceState(null, "", endereco);
      if (temDocumentos && !payload.versao && !payload.legado && !payload.execucao) void gerar(true);
    }).catch((e: unknown) => {
      if (controller.signal.aborted) return;
      setCarregando(false);
      setErro(e instanceof Error ? e.message : "Não foi possível abrir o resumo.");
    });
    return () => controller.abort();
  }, [aplicarDados, carregar, gerar, primeiraAnalise, temDocumentos]);

  const execucaoAtiva = dados?.execucao?.estado === "running";
  useEffect(() => {
    if (!execucaoAtiva || enviando) return;
    const controller = new AbortController();
    let timer: number;
    async function acompanhar() {
      try {
        const payload = await carregar(controller.signal);
        if (controller.signal.aborted) return;
        aplicarDados(payload);
        if (payload.execucao?.estado !== "running") {
          if (payload.execucao?.estado === "published") window.dispatchEvent(new Event("ai_credit_used"));
          return;
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      timer = window.setTimeout(() => void acompanhar(), 4000);
    }
    timer = window.setTimeout(() => void acompanhar(), 4000);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [aplicarDados, carregar, enviando, execucaoAtiva]);

  const versao = dados?.versao;
  const desatualizado = Boolean(dados?.desatualizado);
  const legado = dados?.legado;
  useEffect(() => {
    if (!versao || desatualizado) {
      onBriefingChange(desatualizado ? "" : formatarBriefingParaChat(legado ?? null));
      return;
    }
    const resumo = versao.resumo;
    const fontes = resumo.achados
      .filter((achado) => achado.estado === "documentado" && achado.fontes.length)
      .map((achado) => `${achado.titulo}: ${achado.descricao} [${achado.fontes[0].nome}, ${achado.fontes[0].localizador}]`);
    onBriefingChange([`Análise inicial da IA (${resumo.estado}):`, resumo.objeto, ...fontes].join("\n").slice(0, 6000));
  }, [desatualizado, legado, onBriefingChange, versao]);

  const analisando = enviando || execucaoAtiva;
  const erroVisivel = erro || (dados?.execucao?.estado === "failed" ? dados.execucao.erro : "");
  return (
    <div className="space-y-4 text-slate-950 dark:text-slate-100">
      <section id="analise-bid" aria-labelledby="analise-bid-titulo" tabIndex={-1} className={`${painel} scroll-mt-36`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="analise-bid-titulo" className="text-lg font-bold">Análise do BID</h2>
            {versao ? <p className={`mt-1 ${textoSecundario}`}>{versao.resumo.estado === "parcial" ? "Análise parcial" : "Leitura concluída"} · {new Date(versao.geradoEm).toLocaleString("pt-BR")}</p> : null}
          </div>
          <button type="button" onClick={() => void gerar(false)} disabled={carregando || analisando || !temDocumentos || dados?.indisponivel} className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700">
            {analisando ? "Em análise" : versao || legado ? "Regenerar resumo · 1 crédito" : "Gerar resumo · 1 crédito"}
          </button>
        </div>
        {carregando ? <p className={`mt-3 ${textoSecundario}`} role="status">Carregando análise salva…</p> : null}
        {analisando ? <AnaliseEmAndamento temVersaoAnterior={Boolean(versao || legado)} /> : null}
        {dados?.indisponivel ? <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">A nova análise ainda não está disponível neste ambiente.</p> : null}
        {dados?.avisoCadastro ? <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200" role="status">{dados.avisoCadastro}</p> : null}
        {desatualizado ? <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">O pacote de documentos mudou. Regenere o resumo para revisar os prazos e as exigências atuais.</p> : null}
        {!carregando && !analisando && !versao && !legado && !dados?.indisponivel ? <p className={`mt-3 ${textoSecundario}`}>{temDocumentos ? "Gere o resumo para conferir prazos, exigências e dúvidas do pacote documental." : "Anexe os documentos da oportunidade para gerar o resumo."}</p> : null}
        {erroVisivel ? <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200" role="alert">{erroVisivel}</p> : null}
      </section>
      {dados && versao ? (
        <AnaliseDocumental key={versao.id} bidId={bidId} snapshot={versao.resumo} revisao={dados.revisao.dados} versaoId={versao.id} desatualizado={desatualizado} />
      ) : legado ? (
        <section id="resumo-anterior-bid" aria-labelledby="resumo-anterior-bid-titulo" tabIndex={-1} className={`${painel} scroll-mt-36`}>
          <h3 id="resumo-anterior-bid-titulo" className="font-bold">Resumo anterior</h3>
          <p className={`mb-4 mt-1 ${textoSecundario}`}>Este resumo foi salvo sem fontes verificadas por item.</p>
          <BriefingComercialView briefing={legado} />
        </section>
      ) : null}
      {!carregando && dados ? <CustosDoBid custos={dados.custos} abrir={abrirDimensionamento} /> : null}
    </div>
  );
}
