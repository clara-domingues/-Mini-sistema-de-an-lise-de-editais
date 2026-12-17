"use client";

import { useState, type FormEvent } from "react";
import type { CadastroBid, ResumoBidCamposCadastro, ResumoBidFonte } from "@/lib/resumo-bid";
import { createClient } from "@/lib/supabase/client";

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const campo = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900";

function formatarPrazo(prazo: string | null) {
  if (!prazo) return "A confirmar";
  const [ano, mes, dia] = prazo.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}

function LinkFonte({ bidId, fonte }: { bidId: string; fonte: ResumoBidFonte }) {
  const documento = fonte.documentoId ? encodeURIComponent(fonte.documentoId) : "principal";
  const ponto = fonte.pagina ? `#page=${fonte.pagina}` : "";
  return (
    <a href={`/api/editais/${encodeURIComponent(bidId)}/documentos/${documento}${ponto}`} target="_blank" rel="noreferrer" className="break-words text-blue-700 underline dark:text-blue-300" title={fonte.trecho}>
      {fonte.nome} · {fonte.localizador}
    </a>
  );
}

type Props = {
  bidId: string;
  dados: CadastroBid;
  sugestoes: ResumoBidCamposCadastro | null;
  onSalvo: (dados: CadastroBid, alteracoes: Partial<CadastroBid>) => void;
};

export default function DadosCadastroBid({ bidId, dados, sugestoes, onSalvo }: Props) {
  const [original, setOriginal] = useState<CadastroBid | null>(null);
  const [valor, setValor] = useState("");
  const [prazo, setPrazo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const sugestaoValor = sugestoes?.valorEstimado;
  const sugestaoPrazo = sugestoes?.dataLimite;

  function abrirEdicao(usarSugestoes: boolean) {
    setOriginal(dados);
    setValor(String(dados.valorEstimado ?? (usarSugestoes ? sugestaoValor?.valor : undefined) ?? ""));
    setPrazo(dados.prazo?.slice(0, 10) ?? (usarSugestoes ? sugestaoPrazo?.data : undefined) ?? "");
    setErro("");
    setMensagem("");
  }

  async function salvar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!original || salvando) return;

    const valorNumero = valor.trim() ? Number(valor) : null;
    if (valorNumero !== null && (!Number.isFinite(valorNumero) || valorNumero < 0)) {
      setErro("Informe um valor estimado válido.");
      return;
    }

    const alteracoes: Partial<CadastroBid> = {};
    if (valorNumero !== original.valorEstimado) alteracoes.valorEstimado = valorNumero;
    if ((prazo || null) !== (original.prazo?.slice(0, 10) ?? null)) alteracoes.prazo = prazo || null;
    if (!Object.keys(alteracoes).length) {
      setOriginal(null);
      return;
    }

    setSalvando(true);
    setErro("");
    try {
      const { data, error } = await createClient().from("bids").update({
        ...(alteracoes.valorEstimado !== undefined ? { estimated_value: alteracoes.valorEstimado } : {}),
        ...(alteracoes.prazo !== undefined ? { deadline: alteracoes.prazo } : {}),
      }).eq("id", bidId).select("estimated_value,deadline").single();
      if (error || !data) throw new Error("Não foi possível salvar o valor e o prazo.");
      onSalvo({ valorEstimado: data.estimated_value == null ? null : Number(data.estimated_value), prazo: data.deadline ?? null }, alteracoes);
      setOriginal(null);
      setMensagem("Valor e prazo atualizados.");
    } catch {
      setErro("Não foi possível salvar o valor e o prazo. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <section className="shrink-0 text-sm lg:min-w-[18rem] lg:border-l lg:border-slate-100 lg:pl-6 dark:lg:border-slate-800" aria-label="Valor e prazo da oportunidade">
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="min-w-[8.5rem]">
          <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Valor estimado</dt>
          <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">{dados.valorEstimado === null ? "Não informado" : moeda.format(dados.valorEstimado)}</dd>
          {sugestaoValor?.fontes[0] ? (
            <dd className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              {sugestaoValor.valor === dados.valorEstimado ? "Fonte da IA" : `Fonte: ${moeda.format(sugestaoValor.valor)}`} · <LinkFonte bidId={bidId} fonte={sugestaoValor.fontes[0]} />
            </dd>
          ) : null}
        </div>
        <div className="min-w-[8.5rem]">
          <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Prazo da proposta</dt>
          <dd className="mt-0.5 font-bold text-slate-900 dark:text-white">{formatarPrazo(dados.prazo)}</dd>
          {sugestaoPrazo?.fontes[0] ? (
            <dd className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
              {sugestaoPrazo.data === dados.prazo?.slice(0, 10) ? "Fonte da IA" : `Fonte: ${formatarPrazo(sugestaoPrazo.data)}`} · <LinkFonte bidId={bidId} fonte={sugestaoPrazo.fontes[0]} />
            </dd>
          ) : null}
        </div>
      </dl>
      {original ? (
        <form className="mt-3 space-y-2" onSubmit={salvar}>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs font-medium">Valor estimado (R$)<input className={campo} type="number" min="0" step="0.01" value={valor} onChange={(event) => setValor(event.target.value)} disabled={salvando} /></label>
            <label className="text-xs font-medium">Prazo<input className={campo} type="date" value={prazo} onChange={(event) => setPrazo(event.target.value)} disabled={salvando} /></label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={salvando} className="rounded-lg bg-brand-blue px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-blue-hover disabled:opacity-60">{salvando ? "Salvando…" : "Salvar"}</button>
            <button type="button" disabled={salvando} onClick={() => { setOriginal(null); setErro(""); }} className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:underline dark:text-slate-300">Cancelar</button>
          </div>
        </form>
      ) : (
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
          <button type="button" onClick={() => abrirEdicao(false)} className="py-0.5 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Editar valor e prazo</button>
          {(dados.valorEstimado === null && sugestaoValor) || (dados.prazo === null && sugestaoPrazo) ? (
            <button type="button" onClick={() => abrirEdicao(true)} className="py-0.5 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">Usar dados do resumo</button>
          ) : null}
        </div>
      )}
      {erro ? <p className="mt-1.5 text-xs text-red-700 dark:text-red-300" role="alert">{erro}</p> : null}
      {mensagem ? <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-300" role="status">{mensagem}</p> : null}
    </section>
  );
}
