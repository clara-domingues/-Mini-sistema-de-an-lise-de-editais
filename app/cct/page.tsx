"use client";

import { useEffect, useState, type FormEvent } from "react";
import Nav from "@/components/Nav";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, maskBRLInput, parseBRLInput } from "@/lib/currency";
import { getTenantId } from "@/lib/tenant";
import {
  REGRAS_VIGILANCIA_CE,
  normalizarRegrasComposicao,
  type RegrasComposicaoCct,
} from "@/lib/cct-regras-composicao";
import {
  PACOTE_VIGILANCIA_CE_2026,
  totalPacotePct,
  type EncargoPacoteItem,
} from "@/lib/encargos-pacote";

type Cct = {
  id: string;
  name: string;
  uf: string | null;
  city: string | null;
  categoria: string | null;
  sindicato: string | null;
  piso_mensal: number | null;
  beneficios: {
    vt?: number;
    vr?: number;
    va?: number;
    plano_saude?: number;
    outros?: string;
  };
  encargos: {
    fgts_pct?: number;
    inss_patronal_pct?: number;
    rat_pct?: number;
    terceiros_pct?: number;
    decimo_terceiro_pct?: number;
    ferias_pct?: number;
    terco_ferias_pct?: number;
    aviso_previo_pct?: number;
    outros_pct?: number;
    outros_descricao?: string;
    pacote?: { nome: string; versao: string; fonte?: string };
    outros_itens?: EncargoPacoteItem[];
  };
  regras_composicao?: RegrasComposicaoCct | Record<string, unknown> | null;
  vigencia_inicio: string | null;
  vigencia_fim: string | null;
  notes: string | null;
  active: boolean;
  created_at: string;
};

const ENCARGO_DEFAULTS = {
  fgts_pct: "8",
  inss_patronal_pct: "20",
  rat_pct: "3",
  terceiros_pct: "5,8",
  decimo_terceiro_pct: "8,33",
  ferias_pct: "8,33",
  terco_ferias_pct: "2,78",
  aviso_previo_pct: "1,39",
  outros_pct: "0",
  outros_descricao: "",
};

const ENCARGO_FIELDS = [
  ["fgts_pct", "FGTS (%)"],
  ["inss_patronal_pct", "INSS patronal (%)"],
  ["rat_pct", "RAT / SAT (%)"],
  ["terceiros_pct", "Terceiros / Sistema S (%)"],
  ["decimo_terceiro_pct", "13º salário (%)"],
  ["ferias_pct", "Férias (%)"],
  ["terco_ferias_pct", "1/3 férias (%)"],
  ["aviso_previo_pct", "Aviso prévio (%)"],
  ["outros_pct", "Outros encargos (%)"],
] as const;

const UFS = [
  "AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA",
  "PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO",
];

const CATEGORIAS = [
  "Vigilância",
  "Portaria",
  "Limpeza e conservação",
  "Jardinagem",
  "Recepção",
  "Outro",
];

function pctStr(value: number | undefined, fallback: string) {
  if (value == null || Number.isNaN(value)) return fallback;
  return String(value).replace(".", ",");
}

function parsePct(raw: string): number | undefined {
  const cleaned = raw.trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

function emptyForm() {
  return {
    name: "",
    uf: "",
    city: "",
    categoria: "",
    sindicato: "",
    pisoMensal: "",
    vt: "",
    vr: "",
    va: "",
    planoSaude: "",
    outros: "",
    ...ENCARGO_DEFAULTS,
    vigenciaInicio: "",
    vigenciaFim: "",
    notes: "",
    adicionalNoturnoPct: "0",
    periculosidadeVigilantePct: "0",
    adicionalSdfPct: "0",
    pacoteNome: "",
    pacoteVersao: "",
    pacoteFonte: "",
    outrosItensJson: "",
    active: true,
  };
}

function aplicarPacoteVigilanciaNoForm(
  prev: ReturnType<typeof emptyForm>
): ReturnType<typeof emptyForm> {
  const p = PACOTE_VIGILANCIA_CE_2026;
  return {
    ...prev,
    fgts_pct: pctStr(p.fgts_pct, "8"),
    inss_patronal_pct: pctStr(p.inss_patronal_pct, "20"),
    rat_pct: pctStr(p.rat_pct, "3"),
    terceiros_pct: pctStr(p.terceiros_pct, "5,8"),
    decimo_terceiro_pct: pctStr(p.decimo_terceiro_pct, "8,33"),
    ferias_pct: pctStr(p.ferias_pct, "8,33"),
    terco_ferias_pct: pctStr(p.terco_ferias_pct, "2,78"),
    aviso_previo_pct: pctStr(p.aviso_previo_pct, "1,39"),
    outros_pct: pctStr(p.outros_pct, "25,39"),
    outros_descricao: p.outros_descricao || "",
    pacoteNome: p.pacote?.nome || "",
    pacoteVersao: p.pacote?.versao || "",
    pacoteFonte: p.pacote?.fonte || "",
    outrosItensJson: JSON.stringify(p.outros_itens ?? [], null, 0),
  };
}

function montarRegrasDoForm(form: ReturnType<typeof emptyForm>): RegrasComposicaoCct {
  const noturno = parsePct(form.adicionalNoturnoPct) ?? 0;
  const peric = parsePct(form.periculosidadeVigilantePct) ?? 0;
  const sdf = parsePct(form.adicionalSdfPct) ?? 0;
  const base =
    noturno > 0 || peric > 0 || sdf > 0
      ? { ...REGRAS_VIGILANCIA_CE }
      : { ...normalizarRegrasComposicao({}) };
  return {
    ...base,
    adicional_noturno_pct: noturno,
    periculosidade_regras:
      peric > 0
        ? [
            {
              quando_nome_contem: [
                "VIGILANTE",
                "VIGILANCIA PATRIMONIAL",
                "VIGILÂNCIA PATRIMONIAL",
              ],
              pct: peric,
            },
          ]
        : [],
    adicionais_especiais_regras:
      sdf > 0
        ? [{ quando_nome_contem: ["SDF"], pct: sdf, nome: "SDF" }]
        : [],
    preferir_maior_entre_cct_e_cargo: true,
  };
}

export default function CctPage() {
  const [supabase] = useState(() => createClient());
  const [items, setItems] = useState<Cct[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Cct | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [search, setSearch] = useState("");

  async function reload() {
    const tenantId = await getTenantId(supabase);
    if (!tenantId) return;

    const { data, error } = await supabase
      .from("collective_agreements")
      .select("*")
      .eq("tenant_id", tenantId)
      .order("name", { ascending: true });

    if (error) setErrorMsg(error.message);
    else setItems((data ?? []) as Cct[]);
  }

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const tenantId = await getTenantId(supabase);
        if (!tenantId || !active) return;

        const { data, error } = await supabase
          .from("collective_agreements")
          .select("*")
          .eq("tenant_id", tenantId)
          .order("name", { ascending: true });

        if (error) throw error;
        if (active) setItems((data ?? []) as Cct[]);
      } catch (err: unknown) {
        if (active && err instanceof Error) setErrorMsg(err.message);
      } finally {
        if (active) setLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [supabase]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setErrorMsg(null);
    setModalOpen(true);
  }

  function openEdit(item: Cct) {
    const b = item.beneficios ?? {};
    const e = item.encargos ?? {};
    const regras = normalizarRegrasComposicao(item.regras_composicao);
    const pericVig =
      regras.periculosidade_regras.find((r) =>
        r.quando_nome_contem.some((t) => t.includes("VIGILANT"))
      )?.pct ?? 0;
    setEditing(item);
    setForm({
      name: item.name || "",
      uf: item.uf || "",
      city: item.city || "",
      categoria: item.categoria || "",
      sindicato: item.sindicato || "",
      pisoMensal:
        item.piso_mensal != null
          ? Number(item.piso_mensal).toLocaleString("pt-BR", {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })
          : "",
      vt: b.vt != null ? String(b.vt) : "",
      vr: b.vr != null ? String(b.vr) : "",
      va: b.va != null ? String(b.va) : "",
      planoSaude: b.plano_saude != null ? String(b.plano_saude) : "",
      outros: b.outros || "",
      fgts_pct: pctStr(e.fgts_pct, ENCARGO_DEFAULTS.fgts_pct),
      inss_patronal_pct: pctStr(e.inss_patronal_pct, ENCARGO_DEFAULTS.inss_patronal_pct),
      rat_pct: pctStr(e.rat_pct, ENCARGO_DEFAULTS.rat_pct),
      terceiros_pct: pctStr(e.terceiros_pct, ENCARGO_DEFAULTS.terceiros_pct),
      decimo_terceiro_pct: pctStr(e.decimo_terceiro_pct, ENCARGO_DEFAULTS.decimo_terceiro_pct),
      ferias_pct: pctStr(e.ferias_pct, ENCARGO_DEFAULTS.ferias_pct),
      terco_ferias_pct: pctStr(e.terco_ferias_pct, ENCARGO_DEFAULTS.terco_ferias_pct),
      aviso_previo_pct: pctStr(e.aviso_previo_pct, ENCARGO_DEFAULTS.aviso_previo_pct),
      outros_pct: pctStr(e.outros_pct, ENCARGO_DEFAULTS.outros_pct),
      outros_descricao: e.outros_descricao || "",
      vigenciaInicio: item.vigencia_inicio || "",
      vigenciaFim: item.vigencia_fim || "",
      notes: item.notes || "",
      adicionalNoturnoPct: pctStr(regras.adicional_noturno_pct, "0"),
      periculosidadeVigilantePct: pctStr(pericVig, "0"),
      adicionalSdfPct: pctStr(
        regras.adicionais_especiais_regras.find((r) =>
          r.quando_nome_contem.some((t) => /SDF/i.test(t))
        )?.pct,
        "0"
      ),
      pacoteNome: e.pacote?.nome || "",
      pacoteVersao: e.pacote?.versao || "",
      pacoteFonte: e.pacote?.fonte || "",
      outrosItensJson: e.outros_itens?.length
        ? JSON.stringify(e.outros_itens)
        : "",
      active: item.active !== false,
    });
    setErrorMsg(null);
    setModalOpen(true);
  }

  function setField<K extends keyof ReturnType<typeof emptyForm>>(
    key: K,
    value: ReturnType<typeof emptyForm>[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);

    try {
      const tenantId = await getTenantId(supabase);
      if (!tenantId) throw new Error("Organização não encontrada.");

      const name = form.name.trim();
      if (!name) throw new Error("Informe o nome da convenção.");

      const piso = form.pisoMensal
        ? parseBRLInput(form.pisoMensal)
        : null;

      const payload = {
        tenant_id: tenantId,
        name,
        uf: form.uf || null,
        city: form.city.trim() || null,
        categoria: form.categoria.trim() || null,
        sindicato: form.sindicato.trim() || null,
        piso_mensal: piso,
        beneficios: {
          vt: form.vt ? Number(form.vt.replace(",", ".")) : undefined,
          vr: form.vr ? Number(form.vr.replace(",", ".")) : undefined,
          va: form.va ? Number(form.va.replace(",", ".")) : undefined,
          plano_saude: form.planoSaude
            ? Number(form.planoSaude.replace(",", "."))
            : undefined,
          outros: form.outros.trim() || undefined,
        },
        encargos: {
          fgts_pct: parsePct(form.fgts_pct),
          inss_patronal_pct: parsePct(form.inss_patronal_pct),
          rat_pct: parsePct(form.rat_pct),
          terceiros_pct: parsePct(form.terceiros_pct),
          decimo_terceiro_pct: parsePct(form.decimo_terceiro_pct),
          ferias_pct: parsePct(form.ferias_pct),
          terco_ferias_pct: parsePct(form.terco_ferias_pct),
          aviso_previo_pct: parsePct(form.aviso_previo_pct),
          outros_pct: parsePct(form.outros_pct),
          outros_descricao: form.outros_descricao.trim() || undefined,
          ...(form.pacoteNome.trim() && form.pacoteVersao.trim()
            ? {
                pacote: {
                  nome: form.pacoteNome.trim(),
                  versao: form.pacoteVersao.trim(),
                  fonte: form.pacoteFonte.trim() || undefined,
                },
              }
            : {}),
          ...(() => {
            if (!form.outrosItensJson.trim()) return {};
            try {
              const parsed = JSON.parse(form.outrosItensJson) as EncargoPacoteItem[];
              if (!Array.isArray(parsed)) return {};
              return { outros_itens: parsed };
            } catch {
              return {};
            }
          })(),
        },
        vigencia_inicio: form.vigenciaInicio || null,
        vigencia_fim: form.vigenciaFim || null,
        notes: form.notes.trim() || null,
        regras_composicao: montarRegrasDoForm(form),
        active: form.active,
      };

      if (editing) {
        const { error } = await supabase
          .from("collective_agreements")
          .update(payload)
          .eq("id", editing.id)
          .eq("tenant_id", tenantId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("collective_agreements")
          .insert(payload);
        if (error) throw error;
      }

      setModalOpen(false);
      await reload();
    } catch (err: unknown) {
      if (err instanceof Error) setErrorMsg(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Excluir esta convenção coletiva?")) return;
    setDeletingId(id);
    try {
      const tenantId = await getTenantId(supabase);
      if (!tenantId) return;
      const { error } = await supabase
        .from("collective_agreements")
        .delete()
        .eq("id", id)
        .eq("tenant_id", tenantId);
      if (error) throw error;
      await reload();
    } catch (err: unknown) {
      if (err instanceof Error) setErrorMsg(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  const filtered = items.filter((item) => {
    const q = search.trim().toLocaleLowerCase("pt-BR");
    if (!q) return true;
    return (
      item.name.toLocaleLowerCase("pt-BR").includes(q) ||
      (item.uf ?? "").toLocaleLowerCase("pt-BR").includes(q) ||
      (item.categoria ?? "").toLocaleLowerCase("pt-BR").includes(q) ||
      (item.sindicato ?? "").toLocaleLowerCase("pt-BR").includes(q) ||
      (item.city ?? "").toLocaleLowerCase("pt-BR").includes(q)
    );
  });

  return (
    <div className="flex min-h-screen w-full bg-slate-100 dark:bg-slate-950 transition-colors">
      <Nav />
      <main className="flex-1 w-full overflow-y-auto px-8 py-8 text-slate-900 dark:text-slate-100 lg:px-12">
        <div className="w-full space-y-8">
          <header className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Convenções coletivas (CCT)
              </h1>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                Cadastre piso, benefícios, encargos, adicionais (noturno/periculosidade) e vigência por UF/categoria.
              </p>
            </div>

            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12h14" />
                <path d="M12 5v14" />
              </svg>
              Nova CCT
            </button>
          </header>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-4 text-sm text-red-800 dark:text-red-200">
              {errorMsg}
            </div>
          )}

          <div className="max-w-md">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, UF, categoria..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
            />
          </div>

          {loading ? (
            <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-slate-500 shadow-sm">
              Carregando convenções...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center shadow-sm">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Nenhuma CCT cadastrada
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Cadastre a primeira convenção coletiva da sua operação.
              </p>
              <button
                type="button"
                onClick={openCreate}
                className="mt-6 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
              >
                Cadastrar agora
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filtered.map((item) => (
                <div
                  key={item.id}
                  className="group relative space-y-3 rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm transition hover:border-blue-300 dark:hover:border-blue-600 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {item.uf && (
                        <span className="rounded-full bg-blue-50 dark:bg-blue-950 px-2.5 py-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                          {item.uf}
                        </span>
                      )}
                      {item.categoria && (
                        <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          {item.categoria}
                        </span>
                      )}
                      {!item.active && (
                        <span className="rounded-full bg-amber-50 dark:bg-amber-950 px-2.5 py-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                          Inativa
                        </span>
                      )}
                    </div>
                    {item.piso_mensal != null && (
                      <span className="text-xs font-semibold text-slate-500">
                        Piso {formatBRL(Number(item.piso_mensal))}
                      </span>
                    )}
                  </div>

                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">
                      {item.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {item.sindicato || "Sindicato não informado"}
                      {item.city ? ` • ${item.city}` : ""}
                    </p>
                    {(item.vigencia_inicio || item.vigencia_fim) && (
                      <p className="mt-1 text-xs text-slate-400">
                        Vigência: {item.vigencia_inicio || "—"} → {item.vigencia_fim || "—"}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-slate-400">
                      FGTS {item.encargos?.fgts_pct ?? 8}%
                      {" · "}INSS {item.encargos?.inss_patronal_pct ?? 20}%
                      {" · "}13º {item.encargos?.decimo_terceiro_pct ?? 8.33}%
                    </p>
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 transition hover:bg-blue-50 dark:hover:bg-blue-950/50 hover:text-blue-600"
                    >
                      Editar
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      disabled={deletingId === item.id}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-400 transition hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-600 disabled:opacity-50"
                    >
                      Excluir
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {modalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-6">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {editing ? "Editar CCT" : "Nova convenção coletiva"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={(e) => void handleSave(e)} className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Nome *
                    </label>
                    <input
                      required
                      value={form.name}
                      onChange={(e) => setField("name", e.target.value)}
                      placeholder="Ex: CCT Vigilantes CE 2026"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        UF
                      </label>
                      <select
                        value={form.uf}
                        onChange={(e) => setField("uf", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      >
                        <option value="">—</option>
                        {UFS.map((uf) => (
                          <option key={uf} value={uf}>{uf}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Cidade
                      </label>
                      <input
                        value={form.city}
                        onChange={(e) => setField("city", e.target.value)}
                        placeholder="Opcional"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Categoria
                      </label>
                      <select
                        value={form.categoria}
                        onChange={(e) => setField("categoria", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      >
                        <option value="">Selecione...</option>
                        {CATEGORIAS.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Sindicato
                      </label>
                      <input
                        value={form.sindicato}
                        onChange={(e) => setField("sindicato", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Piso mensal
                      </label>
                      <input
                        value={form.pisoMensal}
                        onChange={(e) =>
                          setField("pisoMensal", maskBRLInput(e.target.value))
                        }
                        placeholder="R$ 0,00"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Benefícios
                    </p>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {(
                        [
                          ["vt", "VT"],
                          ["vr", "VR"],
                          ["va", "VA"],
                          ["planoSaude", "Plano"],
                        ] as const
                      ).map(([key, label]) => (
                        <div key={key}>
                          <label className="mb-1 block text-[11px] text-slate-500">{label}</label>
                          <input
                            value={form[key]}
                            onChange={(e) => setField(key, e.target.value)}
                            placeholder="0"
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm outline-none focus:border-blue-600"
                          />
                        </div>
                      ))}
                    </div>
                    <input
                      value={form.outros}
                      onChange={(e) => setField("outros", e.target.value)}
                      placeholder="Outros benefícios (texto livre)"
                      className="mt-3 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Encargos / pacote versionado
                    </p>
                    <p className="mb-3 text-[11px] text-slate-500 dark:text-slate-400">
                      Pacote nomeado reutilizável (ex.: vigilância CE 2026). O motor soma os %; o pacote documenta o breakdown.
                      {form.pacoteNome
                        ? ` Ativo: ${form.pacoteNome} ${form.pacoteVersao}.`
                        : " Sem pacote nomeado."}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => aplicarPacoteVigilanciaNoForm(prev))
                      }
                      className="mb-3 text-xs font-semibold text-blue-600 hover:underline"
                    >
                      Aplicar pacote vigilância CE 2026 (
                      {totalPacotePct(PACOTE_VIGILANCIA_CE_2026)
                        .toFixed(2)
                        .replace(".", ",")}
                      %)
                    </button>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {ENCARGO_FIELDS.map(([key, label]) => (
                        <div key={key}>
                          <label className="mb-1 block text-[11px] text-slate-500">{label}</label>
                          <input
                            value={form[key]}
                            onChange={(e) => setField(key, e.target.value)}
                            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm outline-none focus:border-blue-600"
                          />
                        </div>
                      ))}
                    </div>
                    <input
                      value={form.outros_descricao}
                      onChange={(e) => setField("outros_descricao", e.target.value)}
                      placeholder="Descrição de outros encargos"
                      className="mt-3 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Adicionais (regras da CCT)
                    </p>
                    <p className="mb-3 text-[11px] text-slate-500 dark:text-slate-400">
                      Fonte da verdade para planilha aberta: noturno por escala, periculosidade por função e SDF (quando o cargo cita SDF).
                      Posto 24h usa fator parcial do noturno; escala noturna usa 100%.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">
                          Adicional noturno (%)
                        </label>
                        <input
                          value={form.adicionalNoturnoPct}
                          onChange={(e) =>
                            setField("adicionalNoturnoPct", e.target.value)
                          }
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm outline-none focus:border-blue-600"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">
                          Periculosidade vigilante (%)
                        </label>
                        <input
                          value={form.periculosidadeVigilantePct}
                          onChange={(e) =>
                            setField("periculosidadeVigilantePct", e.target.value)
                          }
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm outline-none focus:border-blue-600"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] text-slate-500">
                          SDF / pacote especial (%)
                        </label>
                        <input
                          value={form.adicionalSdfPct}
                          onChange={(e) =>
                            setField("adicionalSdfPct", e.target.value)
                          }
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setField(
                          "adicionalNoturnoPct",
                          pctStr(REGRAS_VIGILANCIA_CE.adicional_noturno_pct, "20")
                        );
                        setField("periculosidadeVigilantePct", "30");
                        setField("adicionalSdfPct", "100");
                      }}
                      className="mt-3 text-xs font-semibold text-blue-600 hover:underline"
                    >
                      Aplicar preset vigilância CE (noturno 20% · peric. 30% · SDF 100%)
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Vigência início
                      </label>
                      <input
                        type="date"
                        value={form.vigenciaInicio}
                        onChange={(e) => setField("vigenciaInicio", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Vigência fim
                      </label>
                      <input
                        type="date"
                        value={form.vigenciaFim}
                        onChange={(e) => setField("vigenciaFim", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Observações
                    </label>
                    <textarea
                      value={form.notes}
                      onChange={(e) => setField("notes", e.target.value)}
                      rows={2}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={form.active}
                      onChange={(e) => setField("active", e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    CCT ativa
                  </label>

                  <div className="flex justify-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
                    <button
                      type="button"
                      onClick={() => setModalOpen(false)}
                      className="rounded-xl px-4 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
                    >
                      {saving ? "Salvando..." : "Salvar CCT"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
