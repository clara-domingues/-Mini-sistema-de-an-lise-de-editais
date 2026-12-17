"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import Nav from "@/components/Nav";
import ChatEditalModal from "@/components/ChatEditalModal";
import { KANBAN_COLUNAS, labelDoStatus } from "@/lib/kanban-colunas";
import { etapaDoStatus } from "@/lib/bid-workflow";

const COLUMNS = KANBAN_COLUNAS.map((c) => ({
  id: c.slug,
  label: c.label.toUpperCase(),
  color: c.cor,
}));

type Client = {
  id: string;
  name: string;
};

type Bid = {
  id: string;
  title: string;
  description?: string | null;
  client_id: string;
  status: string;
  estimated_value: number | null;
  deadline: string | null;
  clients?: Client;
};

function normalizeStatus(raw: string | null | undefined): string {
  const id = (raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return COLUMNS.some((c) => c.id === id) ? id : "a_fazer";
}

function diaDoPrazo(prazo: string | null) {
  return prazo?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "";
}

function formatarPrazo(prazo: string | null) {
  const dia = diaDoPrazo(prazo);
  if (!dia) return "—";
  const [ano, mes, data] = dia.split("-");
  return `${data}/${mes}/${ano}`;
}

export default function EditaisKanbanPage() {
  const router = useRouter();
  const supabase = createClient();
  const [bids, setBids] = useState<Bid[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);

  // Estados de Filtros e Busca
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState("TODOS");

  // Modal de Criação
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [clientId, setClientId] = useState("");
  const [status, setStatus] = useState("analise_inicial");
  const [mainFile, setMainFile] = useState<File | null>(null);
  const [annexFiles, setAnnexFiles] = useState<File[]>([]);
  const [formLoading, setFormLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal de Edição
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editingBid, setEditingBid] = useState<Bid | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editClientId, setEditClientId] = useState("");
  const [editStatus, setEditStatus] = useState("a_fazer");
  const [editEstimatedValue, setEditEstimatedValue] = useState("");
  const [editDeadline, setEditDeadline] = useState("");
  const [editFormLoading, setEditFormLoading] = useState(false);

  // Estados para cadastro rápido de novo cliente
  const [showNewClientInput, setShowNewClientInput] = useState(false);
  const [newClientName, setNewClientName] = useState("");
  const [creatingClient, setCreatingClient] = useState(false);

  const [chatOpen, setChatOpen] = useState(false);
  const [selectedBid, setSelectedBid] = useState<Bid | null>(null);

  async function loadData(showLoader = false) {
    if (showLoader) setLoading(true);
    setErrorMsg(null);
    try {
      let bidsData: Bid[] | null = null;
      const withJoin = await supabase.from("bids").select("*, clients(id, name)");

      if (withJoin.error) {
        const plain = await supabase.from("bids").select("*");
        if (plain.error) {
          setErrorMsg(`Não foi possível carregar as oportunidades: ${plain.error.message}`);
        } else {
          bidsData = plain.data as Bid[];
        }
      } else {
        bidsData = withJoin.data as Bid[];
      }

      const clientsRes = await supabase.from("clients").select("id, name").order("name");

      const sorted = [...(bidsData || [])].sort((a, b) => {
        const ca = (a as { created_at?: string }).created_at || "";
        const cb = (b as { created_at?: string }).created_at || "";
        return cb.localeCompare(ca);
      });

      setBids(sorted);
      setClients(clientsRes.data || []);
    } catch (err) {
      console.error("Erro geral:", err);
      setErrorMsg("Erro inesperado ao carregar os dados.");
    } finally {
      if (showLoader) setLoading(false);
    }
  }

  useEffect(() => {
    let isMounted = true;

    async function init() {
      setLoading(true);
      try {
        let bidsData: Bid[] | null = null;
        const withJoin = await supabase.from("bids").select("*, clients(id, name)");

        if (withJoin.error) {
          const plain = await supabase.from("bids").select("*");
          bidsData = plain.data as Bid[];
        } else {
          bidsData = withJoin.data as Bid[];
        }

        const clientsRes = await supabase.from("clients").select("id, name").order("name");

        if (isMounted) {
          const sorted = [...(bidsData || [])].sort((a, b) => {
            const ca = (a as { created_at?: string }).created_at || "";
            const cb = (b as { created_at?: string }).created_at || "";
            return cb.localeCompare(ca);
          });
          setBids(sorted);
          setClients(clientsRes.data || []);
        }
      } catch (err) {
        console.error("Erro:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    void init();

    return () => {
      isMounted = false;
    };
  }, [supabase]);

  async function handleQuickCreateClient() {
    if (!newClientName.trim()) return;
    setCreatingClient(true);
    setErrorMsg(null);

    try {
      const { data: { user } } = await supabase.auth.getUser();

      const { data, error } = await supabase
        .from("clients")
        .insert([
          {
            name: newClientName.trim(),
            ...(user?.id ? { tenant_id: user.id } : {}),
          },
        ])
        .select("id, name")
        .single();

      if (error) {
        throw new Error(`Erro no Supabase (${error.code}): ${error.message}`);
      }

      if (data) {
        setClients((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
        setClientId(data.id);
        setEditClientId(data.id);
        setNewClientName("");
        setShowNewClientInput(false);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao cadastrar cliente.";
      setErrorMsg(msg);
    } finally {
      setCreatingClient(false);
    }
  }

  async function handleCreateBid(e: React.FormEvent) {
    e.preventDefault();

    if (!title.trim() || !clientId) {
      setErrorMsg("Preencha o tÃ­tulo e selecione um cliente/Ã³rgÃ£o.");
      return;
    }

    if (mainFile) {
      const ext = mainFile.name.split(".").pop()?.toLowerCase() || "";
      if (!["pdf", "doc", "docx", "xls", "xlsx"].includes(ext)) {
        setErrorMsg(
          "Documento principal inválido. Use PDF, DOC, DOCX, XLS ou XLSX."
        );
        return;
      }
    }

    const totalFiles = annexFiles.length + (mainFile ? 1 : 0);

    if (totalFiles > 10) {
      setErrorMsg("Você pode enviar no máximo 10 documentos por oportunidade.");
      return;
    }

    const allFiles = [...(mainFile ? [mainFile] : []), ...annexFiles];

    if (allFiles.some((file) => file.size > 15 * 1024 * 1024)) {
      setErrorMsg("Cada documento deve ter no mÃ¡ximo 15 MB.");
      return;
    }

    const totalSize = allFiles.reduce((total, file) => total + file.size, 0);

    if (totalSize > 50 * 1024 * 1024) {
      setErrorMsg("O tamanho total dos documentos nÃ£o pode ultrapassar 50 MB.");
      return;
    }

    setFormLoading(true);
    setErrorMsg(null);

    try {
      const formData = new FormData();

      formData.append("title", title.trim());
      formData.append("description", description.trim());
      formData.append("client_id", clientId);
      formData.append("status", status);

      if (mainFile) {
        formData.append("mainFile", mainFile);
      }

      annexFiles.forEach((file) => {
        formData.append("annexes", file);
      });

      const response = await fetch("/api/editais", {
        method: "POST",
        body: formData,
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || result.message || "Não foi possível cadastrar a oportunidade."
        );
      }

      setTitle("");
      setDescription("");
      setClientId("");
      setStatus("analise_inicial");
      setMainFile(null);
      setAnnexFiles([]);
      setShowNewClientInput(false);
      setModalOpen(false);

      const novoId =
        typeof result.editalId === "string" ? result.editalId : null;
      if (novoId) {
        router.push(`/oportunidades/${novoId}?primeira=1`);
        return;
      }

      await loadData(false);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Erro ao cadastrar a oportunidade.";

      setErrorMsg(msg);
    } finally {
      setFormLoading(false);
    }
  }
  function openEditModal(bid: Bid, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setEditingBid(bid);
    setEditTitle(bid.title || "");
    setEditDescription(bid.description || "");
    setEditClientId(bid.client_id || "");
    setEditStatus(normalizeStatus(bid.status));
    setEditEstimatedValue(bid.estimated_value == null ? "" : String(bid.estimated_value));
    setEditDeadline(diaDoPrazo(bid.deadline));
    setEditModalOpen(true);
  }

  async function handleUpdateBid(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBid) return;
    if (!editTitle.trim() || !editClientId) {
      setErrorMsg("Preencha o título e selecione um cliente/órgão para atualizar.");
      return;
    }

    const valorTexto = editEstimatedValue.trim();
    const valor = valorTexto ? Number(valorTexto) : null;
    if (valor !== null && (!Number.isFinite(valor) || valor < 0)) {
      setErrorMsg("Informe um valor estimado válido e maior ou igual a zero.");
      return;
    }
    const valorOriginal = editingBid.estimated_value == null ? null : Number(editingBid.estimated_value);

    setEditFormLoading(true);
    setErrorMsg(null);

    try {
      const { error } = await supabase
        .from("bids")
        .update({
          title: editTitle.trim(),
          description: editDescription.trim() || null,
          client_id: editClientId,
          status: editStatus,
          ...(valor !== valorOriginal ? { estimated_value: valor } : {}),
          ...(editDeadline !== diaDoPrazo(editingBid.deadline) ? { deadline: editDeadline || null } : {}),
        })
        .eq("id", editingBid.id);

      if (error) {
        throw new Error(`Erro ao atualizar: ${error.message}`);
      }

      setEditModalOpen(false);
      setEditingBid(null);
      await loadData(false);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Erro ao atualizar a oportunidade.";
      setErrorMsg(msg);
    } finally {
      setEditFormLoading(false);
    }
  }

  async function updateBidStatus(bidId: string, newStatus: string) {
    setErrorMsg(null);

    const { data, error } = await supabase
      .from("bids")
      .update({ status: newStatus })
      .eq("id", bidId)
      .select("id");

    if (error) {
      setErrorMsg(`Não foi possível mover a oportunidade: ${error.message}`);
      return;
    }

    if (!data || data.length === 0) {
      setErrorMsg("Nenhuma linha foi atualizada.");
      return;
    }

    setBids((prev) =>
      prev.map((b) => (b.id === bidId ? { ...b, status: newStatus } : b))
    );
  }

  const formatBRL = (val: number | null) => {
    if (val == null) return "—";
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(val);
  };

  const editaisFiltrados = bids.filter((bid) => {
    const atendeBusca =
      bid.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (bid.description && bid.description.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (bid.clients?.name && bid.clients.name.toLowerCase().includes(searchTerm.toLowerCase()));

    const atendeStatus = statusFilter === "TODOS" || normalizeStatus(bid.status) === statusFilter;

    return atendeBusca && atendeStatus;
  });

  const errorBanner = errorMsg && (
    <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-4 text-sm text-red-800 dark:text-red-200">
      {errorMsg}
    </div>
  );

  return (
    <div className="flex min-h-screen w-full bg-slate-100 dark:bg-slate-950 transition-colors">
      <Nav />
      <main className="flex-1 min-w-0 w-full overflow-hidden px-4 py-6 text-slate-900 dark:text-slate-100 sm:px-6 lg:px-10">
        <div className="flex h-full min-h-0 w-full flex-col space-y-6">
          <header className="flex shrink-0 flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Oportunidades
              </h1>
              <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-400">
                Lista de oportunidades — abra o registro para o workflow Resumo →
                Dimensionamento → Proposta.
              </p>
            </div>

            <button
              onClick={() => {
                setErrorMsg(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center justify-center rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              + Nova oportunidade
            </button>
          </header>

          {errorBanner}

          {/* Barra de Pesquisa e Filtros */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm shrink-0 transition-colors">
            <div className="w-full sm:w-80">
              <input
                type="text"
                placeholder="Buscar por título, descrição ou órgão..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-4 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white placeholder-slate-400"
              />
            </div>

            <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
              <label
                htmlFor="filtroStatusSelect"
                className="text-xs font-bold uppercase text-slate-500 dark:text-slate-400"
              >
                Etapa
              </label>
              <select
                id="filtroStatusSelect"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                <option value="TODOS">Todas ({bids.length})</option>
                {COLUMNS.map((col) => (
                  <option key={col.id} value={col.id}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="flex h-64 items-center justify-center text-slate-500 dark:text-slate-400">
              Carregando oportunidades...
            </div>
          ) : editaisFiltrados.length === 0 ? (
            <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-slate-300 text-sm text-slate-500 dark:border-slate-700">
              Nenhuma oportunidade neste filtro.
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Cliente</th>
                      <th className="px-4 py-3">Título</th>
                      <th className="px-4 py-3">Etapa</th>
                      <th className="px-4 py-3">Valor</th>
                      <th className="px-4 py-3">Prazo</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editaisFiltrados.map((bid) => {
                      const etapa = etapaDoStatus(bid.status);
                      return (
                        <tr
                          key={bid.id}
                          className="border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50"
                        >
                          <td className="max-w-[10rem] truncate px-4 py-3 text-xs font-semibold uppercase text-blue-600 dark:text-blue-400">
                            {bid.clients?.name || "—"}
                          </td>
                          <td className="px-4 py-3">
                            <Link
                              href={`/oportunidades/${bid.id}?aba=${etapa.aba}`}
                              className="font-semibold text-slate-900 hover:text-blue-600 dark:text-white dark:hover:text-blue-400"
                            >
                              {bid.title}
                            </Link>
                            {bid.description ? (
                              <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                                {bid.description}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                              {etapa.label}
                            </span>
                            <p className="mt-0.5 text-[10px] text-slate-400">
                              {labelDoStatus(normalizeStatus(bid.status))}
                            </p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700 dark:text-slate-300">
                            {formatBRL(bid.estimated_value)}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-400">
                            {formatarPrazo(bid.deadline)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <Link
                                href={`/oportunidades/${bid.id}?aba=${etapa.aba}`}
                                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                              >
                                Abrir
                              </Link>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  setSelectedBid(bid);
                                  setChatOpen(true);
                                }}
                                className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300"
                              >
                                Chat
                              </button>
                              <button
                                type="button"
                                onClick={(e) => openEditModal(bid, e)}
                                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                              >
                                Editar
                              </button>
                              <select
                                value={normalizeStatus(bid.status)}
                                onChange={(e) => {
                                  void updateBidStatus(bid.id, e.target.value);
                                }}
                                className="max-w-[8rem] truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-[11px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                                title="Status legado"
                              >
                                {COLUMNS.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Modal de Cadastro de Novo Edital */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl text-slate-900 dark:text-slate-100 max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4 mb-4">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white">Nova oportunidade</h3>
              <button
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
              >
                ?
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateBid(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Título da oportunidade *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex: Contratação de solução de software..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100 dark:focus:ring-blue-950"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Especificação / Palavras-chave do Objeto
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Descreva o objeto ou palavras-chave (Ex: Fornecimento de EPIs, luvas amarelas de látex, serviços de limpeza...)"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Cliente / Órgão *
                  </label>
                  {!showNewClientInput && (
                    <button
                      type="button"
                      onClick={() => setShowNewClientInput(true)}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 transition"
                    >
                      + Cadastrar novo órgão
                    </button>
                  )}
                </div>

                {!showNewClientInput ? (
                  <select
                    required
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Selecione um cliente...</option>
                    {clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Nome do novo órgão ou cliente..."
                      value={newClientName}
                      onChange={(e) => setNewClientName(e.target.value)}
                      className="min-w-0 flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm outline-none focus:border-blue-600 text-slate-900 dark:text-slate-100 placeholder-slate-400"
                    />
                    <button
                      type="button"
                      disabled={creatingClient || !newClientName.trim()}
                      onClick={() => void handleQuickCreateClient()}
                      className="rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {creatingClient ? "Salvando..." : "Salvar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewClientInput(false);
                        setNewClientName("");
                      }}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Documento principal do bid (PDF, Word ou Excel)
                </label>

                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setMainFile(file);
                    e.target.value = "";
                  }}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:rounded-xl file:border file:border-slate-300 file:bg-blue-50 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
                />

                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Aceita o mesmo pacote que a operação recebe no bid (RFP em DOCX/PDF, RFI em XLS/XLSX, etc.).
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  A IA preenche o valor estimado e o prazo que encontrar nos documentos. Você pode revisar os campos depois de cadastrar.
                </p>

                {mainFile && (
                  <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <span className="min-w-0 truncate">{mainFile.name}</span>
                    <button
                      type="button"
                      onClick={() => setMainFile(null)}
                      className="ml-2 shrink-0 font-bold text-red-500"
                    >
                      Remover
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Documentos anexos (PDF, Word e Excel)
                </label>

                <input
                  type="file"
                  multiple
                  accept=".pdf,.doc,.docx,.xls,.xlsx"
                  onChange={(e) => {
                    const selectedFiles = Array.from(e.target.files || []);
                    setAnnexFiles((prev) => [...prev, ...selectedFiles]);
                    e.target.value = "";
                  }}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:rounded-xl file:border file:border-slate-300 file:bg-blue-50 file:px-4 file:py-2 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
                />

                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  MÃ¡ximo de 10 documentos no total, 15 MB por arquivo e 50 MB no total.
                </p>

                {annexFiles.length > 0 && (
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-xs text-slate-700 dark:text-slate-300">
                    {annexFiles.map((file, index) => (
                      <li
                        key={`${file.name}-${index}`}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 dark:border-slate-700 dark:bg-slate-800"
                      >
                        <span className="min-w-0 flex-1 truncate">{file.name}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setAnnexFiles((prev) => prev.filter((_, i) => i !== index))
                          }
                          className="ml-2 shrink-0 font-bold text-red-500 hover:text-red-700"
                        >
                          Remover
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Status inicial no Kanban
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Nova oportunidade abre direto na ficha com o guia da 1ª análise (padrão: Análise Inicial).
                </p>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={formLoading}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {formLoading ? "Salvando..." : "Salvar oportunidade"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Edição de Edital */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl text-slate-900 dark:text-slate-100 max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4 mb-4">
              <h3 className="font-bold text-lg text-slate-900 dark:text-white">Editar oportunidade</h3>
              <button
                onClick={() => setEditModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
              >
                ?
              </button>
            </div>

            <form onSubmit={(e) => void handleUpdateBid(e)} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Título da oportunidade *
                </label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Especificação / Palavras-chave do Objeto
                </label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Descreva o objeto ou palavras-chave para orientar a IA..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 outline-none focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Cliente / Órgão *
                </label>
                <select
                  required
                  value={editClientId}
                  onChange={(e) => setEditClientId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="">Selecione um cliente...</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Valor Estimado (R$)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editEstimatedValue}
                    onChange={(e) => setEditEstimatedValue(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Data Limite / Prazo
                  </label>
                  <input
                    type="date"
                    value={editDeadline}
                    onChange={(e) => setEditDeadline(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Status no Kanban
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  {COLUMNS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editFormLoading}
                  className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {editFormLoading ? "Atualizando..." : "Atualizar oportunidade"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Chat IA */}
      {chatOpen && selectedBid && (
        <ChatEditalModal
  isOpen={chatOpen}
  onClose={() => {
    setChatOpen(false);
    setSelectedBid(null);
  }}
  editalId={selectedBid.id}
  editalTitle={selectedBid.title}
/>
      )}
    </div>
  );
}
