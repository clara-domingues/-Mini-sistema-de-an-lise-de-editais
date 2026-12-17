
"use client";

import { useCallback, useEffect, useState } from "react";
import {
  brl,
  calcularLinhaItem,
  normalizarGrupo,
  normalizarItem,
  normalizarPeriodicidade,
  paraNumeroOuNull,
  prepararItemParaSalvar,
  totaisItens,
  type GrupoCusto,
  type ItemUniversal,
  type PeriodicidadeCusto,
} from "@/lib/dimensionamento";
import { calcularPrecoComercialMensal } from "@/lib/formacao-comercial";
import ChatDimensionamento from "@/components/chatdimensionamento";

/* =========================================================
   TIPOS
========================================================= */

interface DimensionamentoCarregado {
  versao?: number;
  estrategia?: string;
  resumo_escopo?: string;
  premissas?: string[];
  itens?: ItemUniversal[];
  valor_total_estimado?: number | null;
}

interface ApiResponse {
  success?: boolean;
  error?: string;
  modo?: string;
  alertas?: string[];
  lacunas?: string[];
  sem_itens_compativeis?: boolean;
  dimensionamento?: DimensionamentoCarregado | null;
}

/* =========================================================
   CONSTANTES
========================================================= */

const GRUPOS: { value: GrupoCusto; label: string }[] = [
  { value: "MAO_DE_OBRA", label: "Mão de obra" },
  { value: "EPI", label: "Equipamentos de proteção individual" },
  { value: "EXAME", label: "Exames ocupacionais" },
  { value: "TREINAMENTO", label: "Treinamentos" },
  { value: "UNIFORME", label: "Uniformes" },
  { value: "MATERIAL", label: "Materiais e insumos" },
  { value: "EQUIPAMENTO", label: "Equipamentos" },
  { value: "SERVICO", label: "Serviços" },
  { value: "BENEFICIO", label: "Benefícios" },
  { value: "ENCARGO", label: "Encargos" },
  { value: "CUSTO_INDIRETO", label: "Custos indiretos" },
  { value: "OUTRO", label: "Outros" },
];

const PERIODICIDADES: { value: PeriodicidadeCusto; label: string }[] = [
  { value: "MENSAL", label: "Mensal" },
  { value: "ANUAL", label: "Anual" },
  { value: "UNICO", label: "Único" },
  { value: "POR_DEMANDA", label: "Por demanda" },
  { value: "DEPRECIACAO", label: "Depreciação" },
];

/* =========================================================
   CAMPO NUMÉRICO
========================================================= */

function NumInput({
  value,
  onChange,
  width = "w-20",
  step = "1",
}: {
  value: number | null;
  onChange: (n: number | null) => void;
  width?: string;
  step?: string;
}) {
  return (
    <input
      type="number"
      min="0"
      step={step}
      value={value === null || !Number.isFinite(value) ? "" : value}
      placeholder="—"
      onChange={(e) => {
        const raw = e.target.value;

        if (raw === "") {
          onChange(null);
          return;
        }

        const n = Number(raw);
        onChange(Number.isFinite(n) && n >= 0 ? n : null);
      }}
      className={`${width} rounded bg-transparent px-1 text-right font-semibold text-red-600 outline-none placeholder:text-amber-500 focus:bg-yellow-100`}
    />
  );
}

/* =========================================================
   COMPONENTE
========================================================= */

export default function PlanilhaDimensionamento({
  editalId,
  tituloEdital,
  valorEstimado,
}: {
  editalId: string;
  logoUrl?: string | null;
  tituloEdital?: string | null;
  valorEstimado?: number | null;
}) {
  const [itens, setItens] = useState<ItemUniversal[]>([]);
  const [resumoEscopo, setResumoEscopo] = useState("");
  const [premissas, setPremissas] = useState<string[]>([]);
  const [alertas, setAlertas] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadedEditalId, setLoadedEditalId] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [exportandoNovati, setExportandoNovati] = useState(false);
  const [exportandoVolumetria, setExportandoVolumetria] = useState(false);
  const [exportandoPlanilhaAberta, setExportandoPlanilhaAberta] =
    useState(false);
  const [gerando, setGerando] = useState(false);
  const [aplicandoInsumos, setAplicandoInsumos] = useState(false);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [despesasPct, setDespesasPct] = useState(0);
  const [impostosPct, setImpostosPct] = useState(0);
  const [lucroPct, setLucroPct] = useState(0);
  const [pricingStatus, setPricingStatus] = useState<string | null>(null);

  // Estado anterior à última alteração feita pelo assistente (para o "Desfazer")
  const [itensAnteriores, setItensAnteriores] =
    useState<ItemUniversal[] | null>(null);

  const [chatAberto, setChatAberto] = useState(false);

  const isLoading = loading || loadedEditalId !== editalId;
  const ocupado =
    salvando ||
    exportando ||
    exportandoNovati ||
    exportandoVolumetria ||
    exportandoPlanilhaAberta ||
    gerando ||
    aplicandoInsumos;

  /* =========================================================
     CARREGAMENTO DOS DADOS
  ========================================================= */

  const carregarParametrosBid = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/editais/${encodeURIComponent(editalId)}/pricing-params`,
        { cache: "no-store" }
      );
      const data = await res.json();
      if (!res.ok || !data.success || !data.params) {
        setPricingStatus(null);
        return;
      }
      setPricingStatus(data.params.status ?? null);
      setDespesasPct(Number(data.params.despesas_adm_pct ?? 0) || 0);
      setImpostosPct(Number(data.params.impostos_pct ?? 0) || 0);
      setLucroPct(Number(data.params.lucro_pct ?? 0) || 0);
    } catch {
      setPricingStatus(null);
    }
  }, [editalId]);

  const buscarDados = useCallback(async () => {
    const res = await fetch(
      `/api/chat-edital/dimensionamento?editalId=${encodeURIComponent(editalId)}`,
      { cache: "no-store" },
    );

    const data = (await res.json()) as ApiResponse;

    if (!res.ok || !data.success) {
      throw new Error(
        data.error || "Não foi possível carregar o dimensionamento.",
      );
    }

    const dim = data.dimensionamento;

    return {
      itens: Array.isArray(dim?.itens)
        ? dim.itens.map(normalizarItem)
        : [],
      resumo: dim?.resumo_escopo ?? "",
      premissas: Array.isArray(dim?.premissas)
        ? dim.premissas
        : [],
    };
  }, [editalId]);

  const carregar = useCallback(async () => {
    setLoading(true);
    setErro("");
    setSucesso("");
    setAlertas([]);

    try {
      const dados = await buscarDados();

      setItens(dados.itens);
      setResumoEscopo(dados.resumo);
      setPremissas(dados.premissas);
      setItensAnteriores(null);
      await carregarParametrosBid();
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Erro inesperado ao carregar a planilha.",
      );

      setItens([]);
    } finally {
      setLoadedEditalId(editalId);
      setLoading(false);
    }
  }, [buscarDados, carregarParametrosBid, editalId]);

  useEffect(() => {
    let ativo = true;

    async function executar() {
      setLoading(true);
      setErro("");
      setSucesso("");

      try {
        const dados = await buscarDados();

        if (ativo) {
          setItens(dados.itens);
          setResumoEscopo(dados.resumo);
          setPremissas(dados.premissas);
        }
      } catch (e) {
        if (ativo) {
          setErro(
            e instanceof Error
              ? e.message
              : "Erro inesperado ao carregar a planilha.",
          );

          setItens([]);
        }
      } finally {
        if (ativo) {
          setLoadedEditalId(editalId);
          setLoading(false);
        }
      }
    }

    void executar();

    return () => {
      ativo = false;
    };
  }, [buscarDados, editalId]);

  // Guia da 1ª análise (e outros) podem regenerar fora deste componente.
  useEffect(() => {
    const onRefresh = () => {
      void carregar();
    };
    window.addEventListener("bidmaster:dimensionamento", onRefresh);
    return () => {
      window.removeEventListener("bidmaster:dimensionamento", onRefresh);
    };
  }, [carregar]);

  /* =========================================================
     EDIÇÃO DOS ITENS
  ========================================================= */

  function atualizarItem(
    itemId: string,
    patch: Partial<ItemUniversal>,
  ) {
    setItens((prev) =>
      prev.map((item) =>
        item.id === itemId ? { ...item, ...patch } : item,
      ),
    );
  }

  function adicionarItem() {
    const novo = normalizarItem({
      item: "Novo item",
      grupo: "OUTRO",
      unidade: "UN",
      quantidade: 1,
      preco_unitario_estimado: null,
      periodicidade: "MENSAL",
      origem: "manual",
      requer_validacao: false,
    });

    setItens((prev) => [...prev, novo]);
  }

  function removerItem(itemId: string) {
    setItens((prev) => prev.filter((item) => item.id !== itemId));
  }

  /* =========================================================
     ASSISTENTE LATERAL
  ========================================================= */

  function aplicarAjustesDoAgente(
    novosItens: ItemUniversal[],
    mensagem: string,
  ) {
    setItensAnteriores(itens);
    setItens(novosItens.map(normalizarItem));
    setErro("");
    setSucesso(mensagem);
  }

  function desfazerAjusteDoAgente() {
    if (!itensAnteriores) return;

    setItens(itensAnteriores);
    setItensAnteriores(null);

    setSucesso(
      "Última alteração do assistente desfeita. Clique em “Salvar alterações” para gravar.",
    );
  }

  /* =========================================================
     MONTAGEM DO DIMENSIONAMENTO
  ========================================================= */

  function montarDimensionamento(lista: ItemUniversal[]) {
    const totais = totaisItens(lista);

    return {
      versao: 1,
      estrategia: "Dimensionamento universal",
      resumo_escopo: resumoEscopo,
      premissas,
      itens: lista,
      totais,
      valor_total_estimado: totais.estimado,
    };
  }

  /* =========================================================
     GERAÇÃO COM IA
  ========================================================= */

  async function gerarComIA() {
    if (
      itens.length > 0 &&
      !window.confirm(
        "Gerar novamente substituirá os itens atuais pelos identificados pela IA e consumirá 1 crédito de IA. Deseja continuar?",
      )
    ) {
      return;
    }

    setGerando(true);
    setErro("");
    setSucesso("");
    setAlertas([]);

    try {
      const res = await fetch("/api/chat-edital/dimensionamento", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          editalId,
          force: true,
        }),
      });

      const data = (await res.json()) as ApiResponse;

      if (!res.ok || !data.success) {
        throw new Error(
          data.error || "Não foi possível gerar com IA.",
        );
      }

      window.dispatchEvent(new Event("ai_credit_used"));

      setAlertas(
        Array.isArray(data.alertas)
          ? data.alertas
          : [],
      );

      // Se a IA não encontrar itens, preserva a planilha atual.
      if (data.sem_itens_compativeis) {
        setErro(
          "A IA não identificou itens nesta oportunidade. A planilha atual foi mantida. Veja os alertas abaixo.",
        );

        return;
      }

      const dim = data.dimensionamento;

      const novos = Array.isArray(dim?.itens)
        ? dim.itens.map(normalizarItem)
        : [];

      setItens(novos);
      setItensAnteriores(null);
      setResumoEscopo(dim?.resumo_escopo ?? "");

      setPremissas(
        Array.isArray(dim?.premissas)
          ? dim.premissas
          : [],
      );

      setSucesso(
        `${novos.length} itens identificados e salvos. Revise os itens marcados como pendentes.`,
      );
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Erro inesperado ao gerar com IA.",
      );
    } finally {
      setGerando(false);
    }
  }

  /* =========================================================
     SALVAMENTO
  ========================================================= */

  async function salvar() {
    setSalvando(true);
    setErro("");
    setSucesso("");

    try {
      const preparados = itens.map(prepararItemParaSalvar);

      const res = await fetch(
        "/api/chat-edital/dimensionamento/salvar",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            editalId,
            resumoEscopo,
            dimensionamento: montarDimensionamento(preparados),
          }),
        },
      );

      const data = (await res.json()) as ApiResponse;

      if (!res.ok || !data.success) {
        throw new Error(
          data.error || "Não foi possível salvar.",
        );
      }

      setItens(preparados);
      setSucesso("Dimensionamento salvo com sucesso.");
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Erro ao salvar as alterações.",
      );
    } finally {
      setSalvando(false);
    }
  }

  /* =========================================================
     EXPORTAÇÃO PARA EXCEL
  ========================================================= */

  async function aplicarInsumos() {
    setAplicandoInsumos(true);
    setErro("");
    setSucesso("");
    try {
      const res = await fetch(
        `/api/editais/${encodeURIComponent(editalId)}/aplicar-insumos`,
        { method: "POST" }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Falha ao aplicar insumos.");
      }
      const dim = data.dimensionamento;
      setItens(
        Array.isArray(dim?.itens) ? dim.itens.map(normalizarItem) : []
      );
      await carregarParametrosBid();
      const lista = Array.isArray(data.aplicados) ? data.aplicados : [];
      setSucesso(
        lista.length
          ? `Insumos aplicados: ${lista.slice(0, 10).join(", ")}${lista.length > 10 ? "…" : ""}`
          : "Insumos reaplicados (nada novo a acrescentar)."
      );
      if (pricingStatus && pricingStatus !== "confirmed") {
        setAlertas((prev) => [
          ...prev.filter((a) => !a.includes("não confirmados")),
          "Parâmetros do bid ainda não confirmados — o preço fica provisório.",
        ]);
      }
    } catch (e) {
      setErro(
        e instanceof Error ? e.message : "Erro ao aplicar insumos."
      );
    } finally {
      setAplicandoInsumos(false);
    }
  }

  async function exportarNovati(format: "xlsx" | "csv" = "xlsx") {
    setExportandoNovati(true);
    setErro("");
    setSucesso("");
    try {
      const preparados = itens.map(prepararItemParaSalvar);
      const res = await fetch(
        `/api/editais/${encodeURIComponent(editalId)}/export-novati`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            format,
            dimensionamento: montarDimensionamento(preparados),
          }),
        }
      );
      if (!res.ok) {
        let mensagem = `Não foi possível exportar Novati (erro ${res.status}).`;
        try {
          const data = await res.json();
          mensagem = data.error || mensagem;
        } catch {
          /* ignore */
        }
        throw new Error(mensagem);
      }
      const arquivo = await res.blob();
      const url = window.URL.createObjectURL(arquivo);
      const link = document.createElement("a");
      link.href = url;
      link.download = `novati_carga_${editalId}.${format === "csv" ? "csv" : "xlsx"}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setSucesso(
        "Carga Novati gerada (layout BidMaster V1). Ajuste o mapa se a Seguro enviar o template oficial."
      );
    } catch (e) {
      setErro(
        e instanceof Error ? e.message : "Erro inesperado ao exportar Novati."
      );
    } finally {
      setExportandoNovati(false);
    }
  }

  async function exportarVolumetria() {
    setExportandoVolumetria(true);
    setErro("");
    setSucesso("");
    try {
      const preparados = itens.map(prepararItemParaSalvar);
      const res = await fetch(
        `/api/editais/${encodeURIComponent(editalId)}/export-volumetria`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            dimensionamento: montarDimensionamento(preparados),
          }),
        }
      );
      if (!res.ok) {
        let mensagem = `Não foi possível exportar a volumetria (erro ${res.status}).`;
        try {
          const data = await res.json();
          mensagem = data.error || mensagem;
        } catch {
          /* ignore */
        }
        throw new Error(mensagem);
      }
      const arquivo = await res.blob();
      const url = window.URL.createObjectURL(arquivo);
      const link = document.createElement("a");
      link.href = url;
      link.download = `volumetria_${editalId}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setSucesso(
        "Planilha de volumetria gerada (função/local/escala/qtd — sem custos)."
      );
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Erro inesperado ao exportar volumetria."
      );
    } finally {
      setExportandoVolumetria(false);
    }
  }

  async function exportarPlanilhaAberta(aplicarNoDim = true) {
    setExportandoPlanilhaAberta(true);
    setErro("");
    setSucesso("");
    try {
      const preparados = itens.map(prepararItemParaSalvar);
      const res = await fetch(
        `/api/editais/${encodeURIComponent(editalId)}/export-planilha-aberta`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            aplicar: aplicarNoDim,
            dimensionamento: montarDimensionamento(preparados),
          }),
        }
      );
      if (!res.ok) {
        let mensagem = `Não foi possível gerar a planilha aberta (erro ${res.status}).`;
        try {
          const data = await res.json();
          mensagem = data.error || mensagem;
        } catch {
          /* ignore */
        }
        throw new Error(mensagem);
      }
      const montanteHdr = res.headers.get("X-Total-Montante");
      const arquivo = await res.blob();
      const url = window.URL.createObjectURL(arquivo);
      const link = document.createElement("a");
      link.href = url;
      link.download = `planilha_aberta_${editalId}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      if (aplicarNoDim) await carregar();
      setSucesso(
        montanteHdr
          ? `Planilha aberta gerada (custo MO ≈ R$ ${Number(montanteHdr).toLocaleString("pt-BR", { minimumFractionDigits: 2 })})${aplicarNoDim ? " e aplicada no dimensionamento." : "."}`
          : "Planilha aberta gerada."
      );
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Erro inesperado ao gerar planilha aberta."
      );
    } finally {
      setExportandoPlanilhaAberta(false);
    }
  }

  async function exportarExcel() {
    setExportando(true);
    setErro("");
    setSucesso("");

    try {
      const preparados = itens.map(prepararItemParaSalvar);

      const res = await fetch(
        `/api/editais/${editalId}/export`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            titulo: tituloEdital ?? null,
            valorEstimado: valorEstimado ?? null,
            dimensionamento: montarDimensionamento(preparados),
            parametros: {
              despesas_pct: despesasPct,
              impostos_pct: impostosPct,
              lucro_pct: lucroPct,
            },
          }),
        },
      );

      if (!res.ok) {
        let mensagem = `Não foi possível exportar o Excel (erro ${res.status}).`;

        try {
          const data = await res.json();
          mensagem = data.error || mensagem;
        } catch {
          // Mantém a mensagem padrão se a resposta não for JSON.
        }

        throw new Error(mensagem);
      }

      const arquivo = await res.blob();
      const url = window.URL.createObjectURL(arquivo);

      const link = document.createElement("a");
      link.href = url;
      link.download = `dimensionamento_${editalId}.xlsx`;

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.URL.revokeObjectURL(url);

      setSucesso("Planilha Excel gerada com sucesso.");
    } catch (e) {
      setErro(
        e instanceof Error
          ? e.message
          : "Erro inesperado ao exportar a planilha.",
      );
    } finally {
      setExportando(false);
    }
  }

  /* =========================================================
     TOTAIS
  ========================================================= */

  const totais = totaisItens(itens);
  const valorEdital = paraNumeroOuNull(valorEstimado);
  const formacao = calcularPrecoComercialMensal(itens, {
    despesas_adm_pct: despesasPct,
    impostos_pct: impostosPct,
    lucro_pct: lucroPct,
  });

  /* =========================================================
     INTERFACE
  ========================================================= */

  return (
    <div
      id="secao-dimensionamento"
      className="flex scroll-mt-6 flex-col gap-6 xl:flex-row xl:items-stretch"
    >
      <section className="min-w-0 flex-1 space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-xl font-bold text-slate-950 dark:text-white">
              Planilha de Dimensionamento
            </h2>

            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Edite quantidades e preços. Os custos mensais são recalculados
              automaticamente.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void gerarComIA()}
              disabled={ocupado || isLoading}
              className="rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {gerando ? "Lendo os documentos..." : "Gerar com IA"}
            </button>

            <button
              type="button"
              onClick={() => void salvar()}
              disabled={ocupado || isLoading}
              className="rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {salvando ? "Salvando..." : "Salvar alterações"}
            </button>

            <button
              type="button"
              onClick={() => void aplicarInsumos()}
              disabled={ocupado || isLoading}
              className="rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
              title="Aplica CCT, encargos, benefícios e kits de cargos nos itens"
            >
              {aplicandoInsumos ? "Aplicando..." : "Aplicar insumos"}
            </button>

            <button
              type="button"
              onClick={() => void exportarVolumetria()}
              disabled={ocupado || isLoading}
              className="rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
              title="Planilha simples pós-bid: função, local, escala e quantidade de postos (sem custos)"
            >
              {exportandoVolumetria
                ? "Gerando volumetria..."
                : "Exportar volumetria"}
            </button>

            <button
              type="button"
              onClick={() => void exportarPlanilhaAberta(true)}
              disabled={ocupado || isLoading}
              className="rounded-xl bg-cyan-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-900 disabled:opacity-50"
              title="Exige volumetria confirmada. Gera custo (CCT + encargos) e aplica no dimensionamento"
            >
              {exportandoPlanilhaAberta
                ? "Gerando planilha aberta..."
                : "Gerar planilha aberta"}
            </button>

            <button
              type="button"
              onClick={() => void exportarExcel()}
              disabled={ocupado || isLoading}
              className="rounded-xl bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-50"
            >
              {exportando ? "Exportando..." : "Exportar para Excel"}
            </button>

            <button
              type="button"
              onClick={() => void exportarNovati("xlsx")}
              disabled={ocupado || isLoading}
              className="rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
              title="Gera arquivo de carga para precificação no Novati (layout BidMaster V1)"
            >
              {exportandoNovati ? "Gerando Novati..." : "Exportar Novati"}
            </button>

            <button
              type="button"
              onClick={() => void carregar()}
              disabled={isLoading || ocupado}
              className="rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {isLoading ? "Atualizando..." : "Recarregar"}
            </button>

            <button
              type="button"
              onClick={() => setChatAberto((aberto) => !aberto)}
              aria-pressed={chatAberto}
              className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white ${
                chatAberto
                  ? "bg-slate-600 hover:bg-slate-700"
                  : "bg-sky-600 hover:bg-sky-700"
              }`}
            >
              {chatAberto
                ? "Recolher assistente"
                : "💬 Abrir assistente"}
            </button>
          </div>
        </header>

        {erro && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200"
          >
            {erro}
          </div>
        )}

        {sucesso && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
          >
            {sucesso}
          </div>
        )}

        {alertas.length > 0 && (
          <div className="max-h-56 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <h4 className="mb-2 font-semibold">
              Alertas e pendências da leitura
            </h4>

            <ul className="list-inside list-disc space-y-1">
              {alertas.map((alerta, index) => (
                <li key={`${index}-${alerta}`}>
                  {alerta}
                </li>
              ))}
            </ul>
          </div>
        )}

        {isLoading ? (
          <p className="p-8 text-center text-sm text-slate-500">
            Carregando dimensionamento...
          </p>
        ) : (
          <>
            <section className="space-y-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  Dados gerais do dimensionamento
                </h3>

                <p className="text-sm text-slate-500">
                  Informações gerais e premissas utilizadas na composição.
                </p>
              </div>

              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                Resumo do escopo

                <textarea
                  value={resumoEscopo}
                  onChange={(e) => setResumoEscopo(e.target.value)}
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                  placeholder="Descreva o escopo do dimensionamento..."
                />
              </label>

              {premissas.length > 0 && (
                <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                  <h4 className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Premissas identificadas
                  </h4>

                  <ul className="list-inside list-disc space-y-1 text-sm text-slate-600 dark:text-slate-400">
                    {premissas.map((premissa, index) => (
                      <li key={`${index}-${premissa}`}>
                        {premissa}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className="space-y-4">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    Itens do dimensionamento
                  </h3>

                  <p className="text-sm text-slate-500">
                    Cadastre e ajuste os custos por grupo, periodicidade e quantidade.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={adicionarItem}
                  className="rounded-lg bg-blue-700 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  + Adicionar item
                </button>
              </div>

              {itens.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
                  Nenhum item no dimensionamento. Clique em &quot;Gerar com IA&quot;
                  para a leitura dos documentos ou adicione um item manualmente.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                  <table className="w-full min-w-300 border-collapse text-sm">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        <th className="p-3 text-left">Descrição</th>
                        <th className="p-3 text-left">Grupo</th>
                        <th className="p-3 text-left">Unidade</th>
                        <th className="p-3 text-right">Quantidade</th>
                        <th className="p-3 text-right">Preço unitário</th>
                        <th className="p-3 text-left">Periodicidade</th>
                        <th className="p-3 text-right">Depr. (meses)</th>
                        <th className="p-3 text-right">Subtotal</th>
                        <th className="p-3 text-right">Custo mensal</th>
                        <th className="p-3 text-center">Ação</th>
                      </tr>
                    </thead>

                    <tbody>
                      {itens.map((item) => {
                        const r = calcularLinhaItem(item);
                        const periodicidade = normalizarPeriodicidade(
                          item.periodicidade,
                        );

                        return (
                          <tr
                            key={item.id}
                            className="border-t border-slate-200 align-top text-slate-800 dark:border-slate-700 dark:text-slate-200"
                          >
                            <td className="p-2">
                              <input
                                value={item.item ?? item.nome ?? ""}
                                onChange={(e) =>
                                  atualizarItem(item.id!, {
                                    item: e.target.value,
                                    nome: e.target.value,
                                  })
                                }
                                className="w-56 rounded border border-slate-300 bg-transparent p-2 dark:border-slate-600"
                              />

                              {r.pendente && (
                                <span className="mt-1 block text-xs text-amber-600">
                                  {r.motivosPendencia.length > 0
                                    ? `Pendente: ${r.motivosPendencia.join(" e ")}`
                                    : "Requer validação"}

                                  {item.requer_validacao === true && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        atualizarItem(item.id!, {
                                          requer_validacao: false,
                                        })
                                      }
                                      className="ml-2 underline hover:text-amber-800"
                                    >
                                      Marcar como validado
                                    </button>
                                  )}
                                </span>
                              )}

                              {(item.pagina_origem || item.trecho_origem) && (
                                <span
                                  className="mt-1 block max-w-56 text-xs text-slate-500"
                                  title={item.trecho_origem ?? ""}
                                >
                                  Documento
                                  {item.pagina_origem
                                    ? `, p. ${item.pagina_origem}`
                                    : ""}
                                  {item.trecho_origem
                                    ? `: “${item.trecho_origem.slice(0, 90)}${
                                        item.trecho_origem.length > 90
                                          ? "…"
                                          : ""
                                      }”`
                                    : ""}
                                </span>
                              )}

                              {item.observacoes && (
                                <span className="mt-1 block text-xs text-slate-500">
                                  {item.observacoes}
                                </span>
                              )}

                              {item.fornecido_por === "contratante" && (
                                <span className="mt-1 block text-xs font-semibold text-sky-600">
                                  Fornecido pela contratante
                                </span>
                              )}
                            </td>

                            <td className="p-2">
                              <select
                                value={normalizarGrupo(item.grupo)}
                                onChange={(e) =>
                                  atualizarItem(item.id!, {
                                    grupo: e.target.value as GrupoCusto,
                                  })
                                }
                                className="w-44 rounded border border-slate-300 bg-white p-2 dark:border-slate-600 dark:bg-slate-900"
                              >
                                {GRUPOS.map((grupo) => (
                                  <option
                                    key={grupo.value}
                                    value={grupo.value}
                                  >
                                    {grupo.label}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="p-2">
                              <input
                                value={item.unidade ?? ""}
                                onChange={(e) =>
                                  atualizarItem(item.id!, {
                                    unidade: e.target.value,
                                  })
                                }
                                className="w-16 rounded border border-slate-300 bg-transparent p-2 dark:border-slate-600"
                              />
                            </td>

                            <td className="p-2 text-right">
                              <NumInput
                                value={r.quantidade}
                                onChange={(n) =>
                                  atualizarItem(item.id!, {
                                    quantidade: n,
                                    quantidade_padrao: n,
                                  })
                                }
                              />
                            </td>

                            <td className="p-2 text-right">
                              <NumInput
                                step="0.01"
                                value={r.precoUnitario}
                                onChange={(n) =>
                                  atualizarItem(item.id!, {
                                    preco_unitario_estimado: n,
                                    preco_unitario: n,
                                  })
                                }
                              />
                            </td>

                            <td className="p-2">
                              <select
                                value={periodicidade}
                                onChange={(e) =>
                                  atualizarItem(item.id!, {
                                    periodicidade: e.target.value as PeriodicidadeCusto,
                                  })
                                }
                                className="w-36 rounded border border-slate-300 bg-white p-2 dark:border-slate-600 dark:bg-slate-900"
                              >
                                {PERIODICIDADES.map((periodo) => (
                                  <option
                                    key={periodo.value}
                                    value={periodo.value}
                                  >
                                    {periodo.label}
                                  </option>
                                ))}
                              </select>
                            </td>

                            <td className="p-2 text-right">
                              {periodicidade === "DEPRECIACAO" ? (
                                <NumInput
                                  width="w-16"
                                  value={paraNumeroOuNull(
                                    item.depreciacao_meses,
                                  )}
                                  onChange={(n) =>
                                    atualizarItem(item.id!, {
                                      depreciacao_meses: n,
                                    })
                                  }
                                />
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            <td className="p-2 text-right font-semibold">
                              {r.subtotal === null
                                ? "—"
                                : brl(r.subtotal)}
                            </td>

                            <td className="p-2 text-right font-semibold text-red-600">
                              {r.custoMensal === null
                                ? "—"
                                : brl(r.custoMensal)}
                            </td>

                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() => removerItem(item.id!)}
                                className="rounded px-2 py-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
                                aria-label="Remover item"
                                title="Remover item"
                              >
                                Remover
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <p className="text-sm text-slate-500">
                    Total estimado dos itens
                  </p>

                  <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {brl(totais.estimado)}
                  </p>

                  {valorEdital !== null && (
                    <p className="mt-1 text-xs text-slate-500">
                      Valor da oportunidade: {brl(valorEdital)}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <p className="text-sm text-slate-500">
                    Custo mensal calculado
                  </p>

                  <p className="mt-1 text-xl font-bold text-red-600">
                    {brl(totais.mensal)}
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <p className="text-sm text-slate-500">
                    Únicos / por demanda
                  </p>

                  <p className="mt-1 text-xl font-bold text-slate-900 dark:text-white">
                    {brl(totais.unico + totais.porDemanda)}
                  </p>

                  <p className="mt-1 text-xs text-slate-500">
                    Fora do custo mensal
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <p className="text-sm text-slate-500">
                    Itens pendentes de validação
                  </p>

                  <p
                    className={`mt-1 text-xl font-bold ${
                      totais.pendentes > 0
                        ? "text-amber-600"
                        : "text-emerald-600"
                    }`}
                  >
                    {totais.pendentes}
                  </p>
                </div>
              </div>

              {totais.pendentes > 0 && (
                <p className="text-xs text-slate-500">
                  Os totais somam apenas itens com quantidade e preço informados.
                </p>
              )}

              <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-4 dark:border-indigo-900 dark:bg-indigo-950/30">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                      Preço comercial estimado
                    </p>
                    <p className="mt-1 text-xs text-indigo-800/80 dark:text-indigo-300/80">
                      Por dentro (DA {despesasPct}% + tributos {impostosPct}% + lucro{" "}
                      {lucroPct}%): {brl(formacao.preco_final_mensal)}
                      {formacao.addons_mensal > 0
                        ? ` + add-ons ${brl(formacao.addons_mensal)}`
                        : ""}
                      {pricingStatus ? ` · status: ${pricingStatus}` : ""}.
                    </p>
                  </div>
                  <p className="text-2xl font-bold text-indigo-700 dark:text-indigo-300">
                    {brl(formacao.preco_comercial_mensal)}
                    <span className="ml-1 text-xs font-semibold text-indigo-500">
                      /mês
                    </span>
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
      </section>

      <ChatDimensionamento
        editalId={editalId}
        itens={itens}
        aberto={chatAberto}
        onFechar={() => setChatAberto(false)}
        onItensAtualizados={aplicarAjustesDoAgente}
        podeDesfazer={itensAnteriores !== null}
        onDesfazer={desfazerAjusteDoAgente}
      />
    </div>
  );
}
