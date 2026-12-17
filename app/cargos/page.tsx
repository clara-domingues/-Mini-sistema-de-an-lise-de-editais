"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Nav from "@/components/Nav";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, maskBRLInput, parseBRLInput } from "@/lib/currency";
import { getTenantId } from "@/lib/tenant";

type CctOption = { id: string; name: string; uf: string | null };
type CatalogOption = {
  id: string;
  name: string;
  unit_price: number | null;
  estimated_price: number | null;
  type: string | null;
};

type KitItem = {
  id: string;
  role_id: string;
  item_id: string;
  quantidade_padrao: number;
  preco_override: number | null;
  depreciacao_override: number | null;
  catalog_items?: CatalogOption | null;
};

type JobRole = {
  id: string;
  nome: string;
  escala: string | null;
  insalubridade_pct: number;
  periculosidade_pct: number;
  cct_id: string | null;
  notes: string | null;
  active: boolean;
  collective_agreements?: CctOption | null;
  job_role_items?: KitItem[];
};

type KitDraft = {
  key: string;
  item_id: string;
  quantidade_padrao: string;
  preco_override: string;
  depreciacao_override: string;
};

function emptyRoleForm() {
  return {
    nome: "",
    escala: "",
    insalubridade: "0",
    periculosidade: "0",
    cctId: "",
    notes: "",
    active: true,
  };
}

export default function CargosPage() {
  const [supabase] = useState(() => createClient());
  const [roles, setRoles] = useState<JobRole[]>([]);
  const [ccts, setCcts] = useState<CctOption[]>([]);
  const [catalog, setCatalog] = useState<CatalogOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<JobRole | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [form, setForm] = useState(emptyRoleForm());
  const [kit, setKit] = useState<KitDraft[]>([]);
  const [search, setSearch] = useState("");

  const catalogById = useMemo(
    () => new Map(catalog.map((c) => [c.id, c])),
    [catalog]
  );

  async function reload() {
    const tenantId = await getTenantId(supabase);
    if (!tenantId) return;

    const [rolesRes, cctRes, catRes] = await Promise.all([
      supabase
        .from("job_roles")
        .select(
          "id,nome,escala,insalubridade_pct,periculosidade_pct,cct_id,notes,active,collective_agreements(id,name,uf),job_role_items(id,role_id,item_id,quantidade_padrao,preco_override,depreciacao_override,catalog_items(id,name,unit_price,estimated_price,type))"
        )
        .eq("tenant_id", tenantId)
        .order("nome", { ascending: true }),
      supabase
        .from("collective_agreements")
        .select("id,name,uf")
        .eq("tenant_id", tenantId)
        .eq("active", true)
        .order("name"),
      supabase
        .from("catalog_items")
        .select("id,name,unit_price,estimated_price,type")
        .eq("tenant_id", tenantId)
        .eq("active", true)
        .order("name"),
    ]);

    if (rolesRes.error) setErrorMsg(rolesRes.error.message);
    else setRoles((rolesRes.data ?? []) as unknown as JobRole[]);

    if (!cctRes.error) setCcts((cctRes.data ?? []) as CctOption[]);
    if (!catRes.error) setCatalog((catRes.data ?? []) as CatalogOption[]);
  }

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        await reload();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase]);

  function openCreate() {
    setEditing(null);
    setForm(emptyRoleForm());
    setKit([]);
    setErrorMsg(null);
    setModalOpen(true);
  }

  function openEdit(role: JobRole) {
    setEditing(role);
    setForm({
      nome: role.nome || "",
      escala: role.escala || "",
      insalubridade: String(role.insalubridade_pct ?? 0),
      periculosidade: String(role.periculosidade_pct ?? 0),
      cctId: role.cct_id || "",
      notes: role.notes || "",
      active: role.active !== false,
    });
    setKit(
      (role.job_role_items ?? []).map((item, idx) => ({
        key: item.id || `k-${idx}`,
        item_id: item.item_id,
        quantidade_padrao: String(item.quantidade_padrao ?? 1),
        preco_override:
          item.preco_override != null
            ? Number(item.preco_override).toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })
            : "",
        depreciacao_override:
          item.depreciacao_override != null
            ? String(item.depreciacao_override)
            : "",
      }))
    );
    setErrorMsg(null);
    setModalOpen(true);
  }

  function setField<K extends keyof ReturnType<typeof emptyRoleForm>>(
    key: K,
    value: ReturnType<typeof emptyRoleForm>[K]
  ) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function addKitLine() {
    setKit((prev) => [
      ...prev,
      {
        key: `new-${Date.now()}-${prev.length}`,
        item_id: "",
        quantidade_padrao: "1",
        preco_override: "",
        depreciacao_override: "",
      },
    ]);
  }

  function updateKit(key: string, patch: Partial<KitDraft>) {
    setKit((prev) =>
      prev.map((line) => (line.key === key ? { ...line, ...patch } : line))
    );
  }

  function removeKit(key: string) {
    setKit((prev) => prev.filter((line) => line.key !== key));
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setErrorMsg(null);

    try {
      const tenantId = await getTenantId(supabase);
      if (!tenantId) throw new Error("Organização não encontrada.");

      const nome = form.nome.trim();
      if (!nome) throw new Error("Informe o nome do cargo.");

      const kitPayload = kit
        .filter((line) => line.item_id)
        .map((line) => {
          const qty = Number(line.quantidade_padrao.replace(",", "."));
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new Error("Quantidade do kit deve ser maior que zero.");
          }
          const preco = line.preco_override
            ? parseBRLInput(line.preco_override)
            : null;
          const dep = line.depreciacao_override
            ? Number(line.depreciacao_override.replace(",", "."))
            : null;
          return {
            item_id: line.item_id,
            quantidade_padrao: qty,
            preco_override: preco,
            depreciacao_override:
              dep != null && Number.isFinite(dep) ? dep : null,
          };
        });

      const rolePayload = {
        tenant_id: tenantId,
        nome,
        escala: form.escala.trim() || null,
        insalubridade_pct: Number(form.insalubridade.replace(",", ".")) || 0,
        periculosidade_pct: Number(form.periculosidade.replace(",", ".")) || 0,
        cct_id: form.cctId || null,
        notes: form.notes.trim() || null,
        active: form.active,
      };

      let roleId = editing?.id;

      if (editing) {
        const { error } = await supabase
          .from("job_roles")
          .update(rolePayload)
          .eq("id", editing.id)
          .eq("tenant_id", tenantId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from("job_roles")
          .insert(rolePayload)
          .select("id")
          .single();
        if (error) throw error;
        roleId = data.id;
      }

      if (!roleId) throw new Error("Não foi possível salvar o cargo.");

      const { error: delErr } = await supabase
        .from("job_role_items")
        .delete()
        .eq("role_id", roleId);
      if (delErr) throw delErr;

      if (kitPayload.length > 0) {
        const { error: kitErr } = await supabase.from("job_role_items").insert(
          kitPayload.map((line) => ({
            role_id: roleId,
            ...line,
          }))
        );
        if (kitErr) throw kitErr;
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
    if (!confirm("Excluir este cargo e o kit associado?")) return;
    setDeletingId(id);
    try {
      const tenantId = await getTenantId(supabase);
      if (!tenantId) return;
      const { error } = await supabase
        .from("job_roles")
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

  const filtered = roles.filter((role) => {
    const q = search.trim().toLocaleLowerCase("pt-BR");
    if (!q) return true;
    return (
      role.nome.toLocaleLowerCase("pt-BR").includes(q) ||
      (role.escala ?? "").toLocaleLowerCase("pt-BR").includes(q) ||
      (role.collective_agreements?.name ?? "")
        .toLocaleLowerCase("pt-BR")
        .includes(q)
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
                Cargos & kits
              </h1>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                Monte o kit de cada função (EPI, exames, treinamentos) a partir do catálogo e vincule a uma CCT.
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
              Novo cargo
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
              placeholder="Buscar cargo, escala ou CCT..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
            />
          </div>

          {loading ? (
            <div className="w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-slate-500 shadow-sm">
              Carregando cargos...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center shadow-sm">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Nenhum cargo cadastrado
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Crie um cargo e associe os itens do catálogo que compõem o kit.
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
            <div className="space-y-3">
              {filtered.map((role) => {
                const kitCount = role.job_role_items?.length ?? 0;
                return (
                  <div
                    key={role.id}
                    className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm"
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900 dark:text-white">
                            {role.nome}
                          </h3>
                          {!role.active && (
                            <span className="rounded-full bg-amber-50 dark:bg-amber-950 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                              Inativo
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Escala {role.escala || "—"}
                          {" • "}Insal. {Number(role.insalubridade_pct) || 0}%
                          {" • "}Peric. {Number(role.periculosidade_pct) || 0}%
                          {role.collective_agreements
                            ? ` • CCT: ${role.collective_agreements.name}`
                            : " • Sem CCT"}
                        </p>
                        {kitCount > 0 ? (
                          <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                            {(role.job_role_items ?? []).slice(0, 6).map((item) => (
                              <li key={item.id} className="truncate">
                                {item.quantidade_padrao}×{" "}
                                {item.catalog_items?.name ?? "Item"}
                                {item.preco_override != null
                                  ? ` (${formatBRL(Number(item.preco_override))})`
                                  : ""}
                              </li>
                            ))}
                            {kitCount > 6 && (
                              <li className="text-slate-400">+{kitCount - 6} itens</li>
                            )}
                          </ul>
                        ) : (
                          <p className="text-xs text-slate-400">Kit vazio</p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEdit(role)}
                          className="rounded-lg bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-blue-50 hover:text-blue-600"
                        >
                          Editar kit
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(role.id)}
                          disabled={deletingId === role.id}
                          className="rounded-lg bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                        >
                          Excluir
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {modalOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
              <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-6">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    {editing ? "Editar cargo & kit" : "Novo cargo & kit"}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    ✕
                  </button>
                </div>

                <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Nome do cargo *
                      </label>
                      <input
                        required
                        value={form.nome}
                        onChange={(e) => setField("nome", e.target.value)}
                        placeholder="Ex: VIGILANTE 12X36"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Escala
                      </label>
                      <input
                        value={form.escala}
                        onChange={(e) => setField("escala", e.target.value)}
                        placeholder="12x36"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        CCT vinculada
                      </label>
                      <select
                        value={form.cctId}
                        onChange={(e) => setField("cctId", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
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
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Insalubridade (%)
                      </label>
                      <input
                        value={form.insalubridade}
                        onChange={(e) => setField("insalubridade", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Periculosidade (%)
                      </label>
                      <input
                        value={form.periculosidade}
                        onChange={(e) => setField("periculosidade", e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                        Kit (itens do catálogo)
                      </p>
                      <button
                        type="button"
                        onClick={addKitLine}
                        className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-blue-50 hover:text-blue-700"
                      >
                        + Item
                      </button>
                    </div>

                    {catalog.length === 0 && (
                      <p className="mb-3 text-xs text-amber-700 dark:text-amber-300">
                        Catálogo vazio — cadastre itens em Catálogo antes de montar o kit.
                      </p>
                    )}

                    <div className="space-y-2">
                      {kit.length === 0 && (
                        <p className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-400">
                          Nenhum item no kit. Clique em “+ Item”.
                        </p>
                      )}
                      {kit.map((line) => {
                        const cat = catalogById.get(line.item_id);
                        const basePrice =
                          cat?.estimated_price ?? cat?.unit_price ?? null;
                        return (
                          <div
                            key={line.key}
                            className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3 sm:grid-cols-12 sm:items-end"
                          >
                            <div className="sm:col-span-5">
                              <label className="mb-1 block text-[11px] text-slate-500">Item</label>
                              <select
                                value={line.item_id}
                                onChange={(e) =>
                                  updateKit(line.key, { item_id: e.target.value })
                                }
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm outline-none focus:border-blue-600"
                              >
                                <option value="">Selecione...</option>
                                {catalog.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                              {basePrice != null && (
                                <p className="mt-1 text-[10px] text-slate-400">
                                  Preço catálogo: {formatBRL(Number(basePrice))}
                                </p>
                              )}
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] text-slate-500">Qtd</label>
                              <input
                                value={line.quantidade_padrao}
                                onChange={(e) =>
                                  updateKit(line.key, {
                                    quantidade_padrao: e.target.value,
                                  })
                                }
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm outline-none focus:border-blue-600"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] text-slate-500">
                                Preço override
                              </label>
                              <input
                                value={line.preco_override}
                                onChange={(e) =>
                                  updateKit(line.key, {
                                    preco_override: maskBRLInput(e.target.value),
                                  })
                                }
                                placeholder="opcional"
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm outline-none focus:border-blue-600"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="mb-1 block text-[11px] text-slate-500">
                                Deprec. (meses)
                              </label>
                              <input
                                value={line.depreciacao_override}
                                onChange={(e) =>
                                  updateKit(line.key, {
                                    depreciacao_override: e.target.value,
                                  })
                                }
                                placeholder="opcional"
                                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-sm outline-none focus:border-blue-600"
                              />
                            </div>
                            <div className="sm:col-span-1 flex sm:justify-end">
                              <button
                                type="button"
                                onClick={() => removeKit(line.key)}
                                className="rounded-lg px-2 py-2 text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                              >
                                Remover
                              </button>
                            </div>
                          </div>
                        );
                      })}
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
                    Cargo ativo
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
                      {saving ? "Salvando..." : "Salvar cargo"}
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
