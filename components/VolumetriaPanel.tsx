"use client";

import { useCallback, useEffect, useState } from "react";
import type { LinhaVolumetria } from "@/lib/exportVolumetria";
import type { BidVolumetria } from "@/lib/bid-volumetria";

type Props = { bidId: string };

type Resumo = {
  linhas: number;
  postos: number;
  efetivo_estimado: number | null;
  locais: number;
};

function statusLabel(status: string | undefined) {
  if (status === "confirmed") return "Confirmada";
  if (status === "draft") return "Rascunho";
  return "Ainda não gerada";
}

function statusClass(status: string | undefined) {
  if (status === "confirmed")
    return "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
  if (status === "draft")
    return "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
  return "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300";
}

export default function VolumetriaPanel({ bidId }: Props) {
  const [vol, setVol] = useState<BidVolumetria | null>(null);
  const [linhas, setLinhas] = useState<LinhaVolumetria[]>([]);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const applyPayload = useCallback(
    (data: { volumetria?: BidVolumetria | null; resumo?: Resumo | null }) => {
      setVol(data.volumetria ?? null);
      setLinhas(data.volumetria?.linhas ?? []);
      setResumo(data.resumo ?? null);
    },
    []
  );

  const load = useCallback(async () => {
    setLoading(true);
    setErro(null);
    try {
      const res = await fetch(
        `/api/editais/${encodeURIComponent(bidId)}/volumetria`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Falha ao carregar.");
      applyPayload(data);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao carregar volumetria.");
    } finally {
      setLoading(false);
    }
  }, [bidId, applyPayload]);

  useEffect(() => {
    void load();
  }, [load]);

  async function callAction(
    action: string,
    extra: Record<string, unknown> = {}
  ) {
    setBusy(true);
    setErro(null);
    setOk(null);
    try {
      const res = await fetch(
        `/api/editais/${encodeURIComponent(bidId)}/volumetria`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, linhas, ...extra }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha na operação.");
      }
      applyPayload(data);
      if (action === "generate") setOk("Volumetria gerada como rascunho.");
      if (action === "save") setOk("Rascunho salvo.");
      if (action === "confirm")
        setOk("Volumetria confirmada — liberada para planilha aberta.");
      if (action === "reopen") setOk("Volumetria reaberta para edição.");
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro.");
    } finally {
      setBusy(false);
    }
  }

  function updateLinha(
    idx: number,
    key: keyof LinhaVolumetria,
    value: string
  ) {
    setLinhas((prev) =>
      prev.map((l, i) => {
        if (i !== idx) return l;
        if (
          key === "quantidade_postos" ||
          key === "efetivo_por_posto" ||
          key === "sequencia"
        ) {
          const n = Number(String(value).replace(",", "."));
          return {
            ...l,
            [key]: Number.isFinite(n) && n > 0 ? n : null,
          };
        }
        return { ...l, [key]: value };
      })
    );
  }

  function addLinha() {
    setLinhas((prev) => [
      ...prev,
      {
        sequencia: prev.length + 1,
        funcao: "",
        local: "",
        endereco: "",
        escala: "",
        quantidade_postos: 1,
        efetivo_por_posto: null,
        observacoes: "",
        origem: "manual",
      },
    ]);
  }

  function removeLinha(idx: number) {
    setLinhas((prev) =>
      prev.filter((_, i) => i !== idx).map((l, i) => ({ ...l, sequencia: i + 1 }))
    );
  }

  const locked = vol?.status === "confirmed";

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Volumetria
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Etapa formal: gerar → conferir postos/locais/escalas → confirmar.
            A planilha aberta só roda com volumetria confirmada.
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${statusClass(vol?.status)}`}
        >
          {statusLabel(vol?.status)}
        </span>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Carregando…</p>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || locked}
              onClick={() => void callAction("generate")}
              className="rounded-xl bg-sky-700 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
            >
              Gerar do dimensionamento
            </button>
            <button
              type="button"
              disabled={busy || locked || linhas.length === 0}
              onClick={() => void callAction("save")}
              className="rounded-xl bg-slate-700 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Salvar rascunho
            </button>
            <button
              type="button"
              disabled={busy || locked || linhas.length === 0}
              onClick={() => void callAction("confirm")}
              className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Confirmar volumetria
            </button>
            {locked && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void callAction("reopen")}
                className="rounded-xl border border-amber-500 px-3 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50 dark:text-amber-300"
              >
                Reabrir edição
              </button>
            )}
            {!locked && (
              <button
                type="button"
                disabled={busy}
                onClick={addLinha}
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200"
              >
                + Linha
              </button>
            )}
          </div>

          {resumo && (
            <p className="mb-3 text-xs text-slate-500">
              {resumo.linhas} linha(s) · {resumo.postos} posto(s) ·{" "}
              {resumo.locais} local(is)
              {resumo.efetivo_estimado != null
                ? ` · efetivo ≈ ${resumo.efetivo_estimado}`
                : ""}
            </p>
          )}

          {erro && (
            <p className="mb-3 text-sm text-red-600 dark:text-red-400">{erro}</p>
          )}
          {ok && (
            <p className="mb-3 text-sm text-emerald-700 dark:text-emerald-400">
              {ok}
            </p>
          )}

          {linhas.length === 0 ? (
            <p className="text-sm text-slate-500">
              Nenhuma linha ainda. Gere a partir do dimensionamento ou dos
              parâmetros do bid.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500 dark:bg-slate-950">
                  <tr>
                    <th className="px-2 py-2">#</th>
                    <th className="px-2 py-2">Função</th>
                    <th className="px-2 py-2">Local</th>
                    <th className="px-2 py-2">Escala</th>
                    <th className="px-2 py-2">Qtd</th>
                    <th className="px-2 py-2">Efetivo</th>
                    {!locked && <th className="px-2 py-2" />}
                  </tr>
                </thead>
                <tbody>
                  {linhas.map((l, idx) => (
                    <tr
                      key={`${l.sequencia}-${idx}`}
                      className="border-t border-slate-100 dark:border-slate-800"
                    >
                      <td className="px-2 py-1.5 text-slate-400">
                        {l.sequencia}
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          disabled={locked || busy}
                          value={l.funcao}
                          onChange={(e) =>
                            updateLinha(idx, "funcao", e.target.value)
                          }
                          className="w-44 rounded border border-slate-200 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          disabled={locked || busy}
                          value={l.local}
                          onChange={(e) =>
                            updateLinha(idx, "local", e.target.value)
                          }
                          className="w-40 rounded border border-slate-200 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          disabled={locked || busy}
                          value={l.escala}
                          onChange={(e) =>
                            updateLinha(idx, "escala", e.target.value)
                          }
                          className="w-32 rounded border border-slate-200 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          disabled={locked || busy}
                          value={l.quantidade_postos ?? ""}
                          onChange={(e) =>
                            updateLinha(
                              idx,
                              "quantidade_postos",
                              e.target.value
                            )
                          }
                          className="w-14 rounded border border-slate-200 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900"
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          disabled={locked || busy}
                          value={l.efetivo_por_posto ?? ""}
                          onChange={(e) =>
                            updateLinha(
                              idx,
                              "efetivo_por_posto",
                              e.target.value
                            )
                          }
                          className="w-14 rounded border border-slate-200 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900"
                        />
                      </td>
                      {!locked && (
                        <td className="px-2 py-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => removeLinha(idx)}
                            className="text-[10px] font-semibold text-red-600 hover:underline"
                          >
                            Remover
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
