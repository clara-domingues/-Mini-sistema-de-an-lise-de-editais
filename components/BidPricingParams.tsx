"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, maskBRLInput, parseBRLInput } from "@/lib/currency";
import { getTenantId } from "@/lib/tenant";
import {
  ENCARGOS_DEFAULT,
  type BidPricingParams,
  type BidPricingStatus,
} from "@/lib/bid-pricing-params";
import {
  ADDONS_PRESET_UNIMED,
  type AddonsComerciais,
} from "@/lib/addons-comerciais";

type CctOption = { id: string; name: string; uf: string | null };

type Props = { bidId: string };

const ENCARGO_FIELDS = [
  ["fgts_pct", "FGTS"],
  ["inss_patronal_pct", "INSS"],
  ["rat_pct", "RAT"],
  ["terceiros_pct", "Terceiros"],
  ["decimo_terceiro_pct", "13º"],
  ["ferias_pct", "Férias"],
  ["terco_ferias_pct", "1/3 férias"],
  ["aviso_previo_pct", "Aviso"],
] as const;

const UFS = [
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA",
  "PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO",
];

function statusLabel(status: BidPricingStatus) {
  if (status === "confirmed") return "Confirmado";
  if (status === "edited") return "Editado (pendente confirmação)";
  return "Sugerido pela IA";
}

function statusClass(status: BidPricingStatus) {
  if (status === "confirmed")
    return "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
  if (status === "edited")
    return "bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300";
  return "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300";
}

function pctToStr(v: number | undefined | null, fallback = "") {
  if (v == null || Number.isNaN(Number(v))) return fallback;
  return String(v).replace(".", ",");
}

export default function BidPricingParamsPanel({ bidId }: Props) {
  const [supabase] = useState(() => createClient());
  const [params, setParams] = useState<(BidPricingParams & {
    collective_agreements?: CctOption | null;
  }) | null>(null);
  const [ccts, setCcts] = useState<CctOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const [uf, setUf] = useState("");
  const [city, setCity] = useState("");
  const [categoria, setCategoria] = useState("");
  const [sindicato, setSindicato] = useState("");
  const [cctId, setCctId] = useState("");
  const [piso, setPiso] = useState("");
  const [vt, setVt] = useState("");
  const [vr, setVr] = useState("");
  const [despesas, setDespesas] = useState("");
  const [impostos, setImpostos] = useState("");
  const [lucro, setLucro] = useState("");
  const [notes, setNotes] = useState("");
  const [encargos, setEncargos] = useState<Record<string, string>>({});
  const [reservaMensal, setReservaMensal] = useState("");
  const [equipMensal, setEquipMensal] = useState("");
  const [escopoMensal, setEscopoMensal] = useState("");
  const [reservaPorPosto, setReservaPorPosto] = useState("");
  const [equipPorPosto, setEquipPorPosto] = useState("");
  const [escopoPorPosto, setEscopoPorPosto] = useState("");

  const fillForm = useCallback((p: BidPricingParams | null) => {
    if (!p) {
      setUf("");
      setCity("");
      setCategoria("");
      setSindicato("");
      setCctId("");
      setPiso("");
      setVt("");
      setVr("");
      setDespesas("");
      setImpostos("");
      setLucro("");
      setNotes("");
      setReservaMensal("");
      setEquipMensal("");
      setEscopoMensal("");
      setReservaPorPosto("");
      setEquipPorPosto("");
      setEscopoPorPosto("");
      setEncargos(
        Object.fromEntries(
          ENCARGO_FIELDS.map(([k]) => [
            k,
            pctToStr(ENCARGOS_DEFAULT[k], String(ENCARGOS_DEFAULT[k])),
          ])
        )
      );
      return;
    }

    setUf(p.uf || "");
    setCity(p.city || "");
    setCategoria(p.categoria || "");
    setSindicato(p.sindicato || "");
    setCctId(p.cct_id || "");
    setPiso(
      p.piso_mensal != null
        ? Number(p.piso_mensal).toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : ""
    );
    setVt(p.beneficios?.vt != null ? String(p.beneficios.vt) : "");
    setVr(p.beneficios?.vr != null ? String(p.beneficios.vr) : "");
    setDespesas(pctToStr(p.despesas_adm_pct));
    setImpostos(pctToStr(p.impostos_pct));
    setLucro(pctToStr(p.lucro_pct));
    setNotes(p.notes || "");
    const ad = (p.addons_comerciais || {}) as AddonsComerciais;
    setReservaMensal(
      ad.reserva_tecnica_mensal != null
        ? Number(ad.reserva_tecnica_mensal).toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : ""
    );
    setEquipMensal(
      ad.equipamentos_mensal != null
        ? Number(ad.equipamentos_mensal).toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : ""
    );
    setEscopoMensal(
      ad.escopo_extra_mensal != null
        ? Number(ad.escopo_extra_mensal).toLocaleString("pt-BR", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
          })
        : ""
    );
    setReservaPorPosto(
      ad.reserva_tecnica_por_posto != null
        ? String(ad.reserva_tecnica_por_posto).replace(".", ",")
        : ""
    );
    setEquipPorPosto(
      ad.equipamentos_por_posto != null
        ? String(ad.equipamentos_por_posto).replace(".", ",")
        : ""
    );
    setEscopoPorPosto(
      ad.escopo_extra_por_posto != null
        ? String(ad.escopo_extra_por_posto).replace(".", ",")
        : ""
    );
    setEncargos(
      Object.fromEntries(
        ENCARGO_FIELDS.map(([k]) => [
          k,
          pctToStr(p.encargos?.[k], pctToStr(ENCARGOS_DEFAULT[k])),
        ])
      )
    );
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const tenantId = await getTenantId(supabase);
      const [res, cctRes] = await Promise.all([
        fetch(`/api/editais/${encodeURIComponent(bidId)}/pricing-params`),
        tenantId
          ? supabase
              .from("collective_agreements")
              .select("id,name,uf")
              .eq("tenant_id", tenantId)
              .eq("active", true)
              .order("name")
          : Promise.resolve({ data: [] as CctOption[] }),
      ]);

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao carregar parâmetros.");
      }

      setParams(data.params);
      fillForm(data.params);
      if ("data" in cctRes) setCcts((cctRes.data ?? []) as CctOption[]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao carregar.");
    } finally {
      setLoading(false);
    }
  }, [bidId, fillForm, supabase]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onRefresh = () => {
      void load();
    };
    window.addEventListener("bidmaster:pricing-params", onRefresh);
    return () => {
      window.removeEventListener("bidmaster:pricing-params", onRefresh);
    };
  }, [load]);

  async function extrair(force = false) {
    setExtracting(true);
    setErrorMsg(null);
    setOkMsg(null);
    try {
      const res = await fetch(
        `/api/editais/${encodeURIComponent(bidId)}/pricing-params/extract`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ force }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha na extração.");
      }
      setParams(data.params);
      fillForm(data.params);
      setOkMsg(
        data.skipped
          ? "Parâmetros já confirmados — use “Reextrair” para sobrescrever."
          : "Parâmetros extraídos. Revise e confirme."
      );
      window.dispatchEvent(new Event("ai_credit_used"));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro na extração.");
    } finally {
      setExtracting(false);
    }
  }

  async function salvar(e: FormEvent, confirm = false) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);
    setOkMsg(null);

    try {
      const body = {
        action: confirm ? "confirm_save" : "save",
        uf,
        city,
        categoria,
        sindicato,
        cct_id: cctId || null,
        piso_mensal: piso ? parseBRLInput(piso) : null,
        beneficios: {
          vt: vt ? Number(vt.replace(",", ".")) : undefined,
          vr: vr ? Number(vr.replace(",", ".")) : undefined,
        },
        encargos: Object.fromEntries(
          ENCARGO_FIELDS.map(([k]) => [
            k,
            encargos[k] ? Number(String(encargos[k]).replace(",", ".")) : undefined,
          ])
        ),
        despesas_adm_pct: despesas ? Number(despesas.replace(",", ".")) : null,
        impostos_pct: impostos ? Number(impostos.replace(",", ".")) : null,
        lucro_pct: lucro ? Number(lucro.replace(",", ".")) : null,
        addons_comerciais: {
          reserva_tecnica_mensal: reservaMensal
            ? parseBRLInput(reservaMensal)
            : null,
          equipamentos_mensal: equipMensal ? parseBRLInput(equipMensal) : null,
          escopo_extra_mensal: escopoMensal
            ? parseBRLInput(escopoMensal)
            : null,
          reserva_tecnica_por_posto: reservaPorPosto
            ? Number(reservaPorPosto.replace(",", "."))
            : null,
          equipamentos_por_posto: equipPorPosto
            ? Number(equipPorPosto.replace(",", "."))
            : null,
          escopo_extra_por_posto: escopoPorPosto
            ? Number(escopoPorPosto.replace(",", "."))
            : null,
          linhas_manuais: params?.addons_comerciais?.linhas_manuais ?? [],
        } satisfies AddonsComerciais,
        funcoes: params?.funcoes ?? [],
        notes,
      };

      const res = await fetch(
        `/api/editais/${encodeURIComponent(bidId)}/pricing-params`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao salvar.");
      }
      setParams(data.params);
      fillForm(data.params);
      setOkMsg(confirm ? "Parâmetros confirmados." : "Alterações salvas.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmarSemEditar() {
    setSaving(true);
    setErrorMsg(null);
    setOkMsg(null);
    try {
      const res = await fetch(
        `/api/editais/${encodeURIComponent(bidId)}/pricing-params`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "confirm" }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao confirmar.");
      }
      setParams(data.params);
      fillForm(data.params);
      setOkMsg("Parâmetros confirmados para este bid.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro ao confirmar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            Premissas do bid
          </p>
          <h2 className="mt-1 text-lg font-bold text-slate-950 dark:text-white">
            Parâmetros de precificação
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Extraídos na análise da IA e vinculados a esta oportunidade. Confirme antes de precificar.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!params && (
            <button
              type="button"
              disabled={extracting}
              onClick={() => void extrair(false)}
              className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {extracting ? "Extraindo..." : "Extrair com IA"}
            </button>
          )}
          {params && (
            <button
              type="button"
              disabled={extracting}
              onClick={() => {
                if (
                  params.status !== "suggested" &&
                  !confirm("Reextrair sobrescreve os parâmetros atuais. Continuar?")
                ) {
                  return;
                }
                void extrair(true);
              }}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {extracting ? "Extraindo..." : "Reextrair"}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      {okMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          {okMsg}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-slate-500">Carregando parâmetros...</p>
      ) : !params ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
          Ainda sem parâmetros neste bid. Extraia com IA ou aguarde a primeira geração do dimensionamento.
        </p>
      ) : (
        <form className="space-y-5" onSubmit={(e) => void salvar(e, false)}>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusClass(params.status)}`}
            >
              {statusLabel(params.status)}
            </span>
            {params.collective_agreements?.name && (
              <span className="text-xs text-slate-500">
                CCT: {params.collective_agreements.name}
              </span>
            )}
            {(params.funcoes?.length ?? 0) > 0 && (
              <span className="text-xs text-slate-500">
                {params.funcoes.length} função(ões) detectada(s)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">UF</label>
              <select
                value={uf}
                onChange={(e) => setUf(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">—</option>
                {UFS.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Cidade</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Categoria</label>
              <input
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">CCT vinculada</label>
              <select
                value={cctId}
                onChange={(e) => setCctId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="">Sem CCT</option>
                {ccts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.uf ? ` (${c.uf})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Sindicato</label>
              <input
                value={sindicato}
                onChange={(e) => setSindicato(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">Piso mensal</label>
              <input
                value={piso}
                onChange={(e) => setPiso(maskBRLInput(e.target.value))}
                placeholder="R$ 0,00"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">VT</label>
              <input
                value={vt}
                onChange={(e) => setVt(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">VR</label>
              <input
                value={vr}
                onChange={(e) => setVr(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div>
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Encargos (%)
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ENCARGO_FIELDS.map(([key, label]) => (
                <div key={key}>
                  <label className="mb-1 block text-[10px] text-slate-500">{label}</label>
                  <input
                    value={encargos[key] ?? ""}
                    onChange={(e) =>
                      setEncargos((prev) => ({ ...prev, [key]: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Despesa adm. (%)
              </label>
              <input
                value={despesas}
                onChange={(e) => setDespesas(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Tributos (%)
              </label>
              <input
                value={impostos}
                onChange={(e) => setImpostos(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
                Lucro (%)
              </label>
              <input
                value={lucro}
                onChange={(e) => setLucro(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Add-ons comerciais (sobre a MO)
            </p>
            <p className="mb-2 text-[11px] text-slate-500">
              Valores do bid — não compensam erro de mão de obra. Prefira total mensal; R$/posto é alternativa.
            </p>
            <button
              type="button"
              onClick={() => {
                const p = ADDONS_PRESET_UNIMED;
                setReservaMensal(
                  Number(p.reserva_tecnica_mensal).toLocaleString("pt-BR", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })
                );
                setEquipMensal(
                  Number(p.equipamentos_mensal).toLocaleString("pt-BR", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })
                );
                setEscopoMensal(
                  Number(p.escopo_extra_mensal).toLocaleString("pt-BR", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })
                );
                setReservaPorPosto("");
                setEquipPorPosto("");
                setEscopoPorPosto("");
              }}
              className="mb-3 text-xs font-semibold text-blue-600 hover:underline"
            >
              Aplicar preset Unimed (reserva + equip + escopo)
            </button>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">
                  Reserva técnica (R$/mês)
                </label>
                <input
                  value={reservaMensal}
                  onChange={(e) => setReservaMensal(maskBRLInput(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">
                  Equipamentos (R$/mês)
                </label>
                <input
                  value={equipMensal}
                  onChange={(e) => setEquipMensal(maskBRLInput(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">
                  Escopo extra (R$/mês)
                </label>
                <input
                  value={escopoMensal}
                  onChange={(e) => setEscopoMensal(maskBRLInput(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">
                  Reserva (R$/posto)
                </label>
                <input
                  value={reservaPorPosto}
                  onChange={(e) => setReservaPorPosto(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">
                  Equip. (R$/posto)
                </label>
                <input
                  value={equipPorPosto}
                  onChange={(e) => setEquipPorPosto(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] text-slate-500">
                  Escopo (R$/posto)
                </label>
                <input
                  value={escopoPorPosto}
                  onChange={(e) => setEscopoPorPosto(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          </div>

          {(params.funcoes?.length ?? 0) > 0 && (
            <div className="rounded-xl border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/40">
              <p className="mb-2 text-[11px] font-semibold uppercase text-slate-500">
                Funções detectadas
              </p>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {params.funcoes.map((f, idx) => (
                  <li key={`${f.nome}-${idx}`}>
                    {f.nome}
                    {f.quantidade_postos != null ? ` · ${f.quantidade_postos} posto(s)` : ""}
                    {f.escala ? ` · ${f.escala}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase text-slate-500">
              Observações
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          {params.piso_mensal != null && (
            <p className="text-xs text-slate-400">
              Piso atual: {formatBRL(Number(params.piso_mensal))}
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              {saving ? "Salvando..." : "Salvar alterações"}
            </button>
            {params.status !== "confirmed" && (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void confirmarSemEditar()}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Confirmar como está
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={(e) => void salvar(e as unknown as FormEvent, true)}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  Salvar e confirmar
                </button>
              </>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
