import {
  calcularLinhaItem,
  totaisItens,
  type ItemUniversal,
} from "@/lib/dimensionamento";
import {
  somaEncargosPct,
  type InsumosBid,
} from "@/lib/aplicar-insumos-bid";
import {
  FORMACAO_SEGURO_DEFAULT,
  itemEhAddonComercial,
  calcularPrecoComercialMensal,
} from "@/lib/formacao-comercial";
import {
  ADDONS_PRESET_UNIMED,
  camadaOptsFromAddons,
} from "@/lib/addons-comerciais";
import { arredondarMoeda } from "@/lib/dimensionamento";
import type { CommercialProposalInput, PostItem } from "@/app/oportunidades/[id]/proposta/types/proposal";

/** Linha no layout RESUMO Seguro (proposta comercial). */
export type QuadroValorLinha = {
  descricao: string;
  grupo: string;
  funcao: string;
  local: string;
  endereco: string;
  escala: string;
  quantidade: number | null;
  efetivo: number | null;
  unidade: string;
  /** Custo MO mensal da linha (antes do por dentro). */
  custoMensal: number | null;
  /** Valor unitário comercial/posto (após formação por dentro). */
  valorUnitario: number | null;
  /** Reserva técnica e prepostos por posto. */
  reservaPorPosto: number | null;
  /** VU + reserva. */
  valorComReserva: number | null;
  /** (VU+reserva) × qtd postos. */
  totalLinha: number | null;
  /** true = equipamentos/escopo/manual (fora do quadro de postos). */
  ehAddon: boolean;
};

export type RascunhoProposta = {
  comercial: CommercialProposalInput;
  tecnica: {
    cliente: string;
    objeto: string;
    uf: string | null;
    cidade: string | null;
    cct: string | null;
    resumoEscopo: string;
    funcoes: Array<{
      nome: string;
      postos: number | null;
      escala: string | null;
    }>;
    premissas: string[];
    alertas: string[];
  };
  quadroValores: QuadroValorLinha[];
  /** Postos agrupados por local (layout RESUMO Seguro). */
  resumoPorLocal: Array<{
    local: string;
    endereco: string;
    linhas: QuadroValorLinha[];
    subtotal: number;
  }>;
  addonsResumo: QuadroValorLinha[];
  formacao: ReturnType<typeof calcularPrecoComercialMensal>;
  prazoMeses: number;
  valorMensal: number;
  valorGlobal: number;
  pricingStatus: string | null;
};

function pctFrac(pct: number | null | undefined, fallback: number) {
  const n = Number(pct);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n > 1 ? n / 100 : n;
}

function parseEscalaObs(obs: string) {
  const escalaMatch = obs.match(/Escala\s+([^·|]+)/i);
  const efetivoMatch = obs.match(/Efetivo\/posto\s+(\d+(?:[.,]\d+)?)/i);
  return {
    escala: escalaMatch ? escalaMatch[1].trim() : "",
    efetivo: efetivoMatch
      ? Number(efetivoMatch[1].replace(",", "."))
      : null,
  };
}

function parseLocalTrecho(item: ItemUniversal) {
  const trecho = String(item.trecho_origem ?? "");
  const parts = trecho.split("|").map((p) => p.trim()).filter(Boolean);
  let local = parts[0] || "";
  const endereco = parts[1] || "";
  const raw = String(item.item ?? item.nome ?? "");
  const em = raw.match(/^(.+?)\s+[—–]\s+(.+)$/);
  if (!local && em) local = em[2].trim();
  return { local, endereco };
}

export function montarRascunhoProposta(opts: {
  cliente: string;
  objeto: string;
  itens: ItemUniversal[];
  resumoEscopo?: string | null;
  premissas?: string[];
  insumos: InsumosBid;
  prazoMeses?: number;
}): RascunhoProposta {
  const prazoMeses = opts.prazoMeses && opts.prazoMeses > 0 ? opts.prazoMeses : 12;
  const params = opts.insumos.params;
  const totais = totaisItens(opts.itens);
  const postosMo = opts.itens
    .filter(
      (i) =>
        !itemEhAddonComercial(i) &&
        String(i.grupo || "").toUpperCase() === "MAO_DE_OBRA"
    )
    .reduce((s, i) => s + (Number(i.quantidade) || 0), 0);
  const addonsRaw = params?.addons_comerciais;
  const addonsHas =
    !!addonsRaw &&
    Object.values(addonsRaw).some((v) =>
      Array.isArray(v) ? v.length > 0 : v != null && Number(v) !== 0
    );
  const comercialOpts = camadaOptsFromAddons(
    addonsHas ? addonsRaw! : {},
    {
      despesas_adm_pct:
        params?.despesas_adm_pct ?? FORMACAO_SEGURO_DEFAULT.despesas_adm_pct,
      impostos_pct:
        params?.impostos_pct ?? FORMACAO_SEGURO_DEFAULT.impostos_pct,
      lucro_pct: params?.lucro_pct ?? FORMACAO_SEGURO_DEFAULT.lucro_pct,
      totalPostos: postosMo,
    }
  );
  // Se o dim já trouxe add-ons nas linhas, não force preset; senão use opts (pode ser 0).
  const formacao = calcularPrecoComercialMensal(opts.itens, comercialOpts);
  const fatorPorDentro =
    formacao.custo_total_mensal > 0
      ? formacao.preco_final_mensal / formacao.custo_total_mensal
      : 1;
  const reservaTotal = Number(comercialOpts.reserva_tecnica_mensal) || 0;
  const reservaPorPosto =
    postosMo > 0 && reservaTotal > 0
      ? arredondarMoeda(reservaTotal / postosMo)
      : reservaTotal > 0
        ? Number(ADDONS_PRESET_UNIMED.reserva_tecnica_mensal) / Math.max(1, postosMo)
        : 0;

  const valorMensal =
    formacao.preco_comercial_mensal > 0
      ? formacao.preco_comercial_mensal
      : formacao.preco_final_mensal > 0
        ? formacao.preco_final_mensal
        : totais.mensal;
  const valorGlobal = valorMensal * prazoMeses;

  const funcoesParams = params?.funcoes?.length
    ? params.funcoes
    : Array.from(
        new Set(
          opts.itens
            .map((i) => String(i.funcao ?? "").trim())
            .filter(Boolean)
        )
      ).map((nome) => ({ nome, quantidade_postos: 1, escala: null as string | null }));

  const piso = Number(params?.piso_mensal ?? 0);
  const encargosPct = params ? somaEncargosPct(params.encargos) : 82;
  const pericFromRole = (nome: string) => {
    const role = opts.insumos.roles.find(
      (r) =>
        r.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase() ===
        nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase()
    );
    return Number(role?.periculosidade_pct ?? 0) / 100;
  };

  const itensProposta: PostItem[] = funcoesParams.map((f, idx) => {
    const nome = f.nome || `Posto ${idx + 1}`;
    const qtd = Math.max(1, Number(f.quantidade_postos ?? 1) || 1);
    const custoMensalFuncao = opts.itens
      .filter((i) => String(i.funcao ?? "") === nome)
      .reduce((acc, i) => acc + (calcularLinhaItem(i).custoMensal ?? 0), 0);

    return {
      id: String(idx + 1),
      cargo: nome,
      quantidade: qtd,
      salarioBase: piso > 0 ? piso : custoMensalFuncao / qtd || 0,
      periculosidadePercentual: pericFromRole(nome),
      encargosSociaisPercentual: encargosPct > 1 ? encargosPct / 100 : encargosPct || 0.82,
      tipoJornada: /noturn/i.test(f.escala ?? "") ? "12h Noturna" : "12h Diurna",
      custoMensalDimensionamento: custoMensalFuncao / qtd,
    };
  });

  if (itensProposta.length === 0) {
    itensProposta.push({
      id: "1",
      cargo: params?.categoria || "Posto",
      quantidade: 1,
      salarioBase: piso || totais.mensal,
      periculosidadePercentual: 0,
      encargosSociaisPercentual: 0.82,
      tipoJornada: "12h Diurna",
      custoMensalDimensionamento: totais.mensal,
    });
  }

  const vt = Number(params?.beneficios?.vt ?? 0);
  const vr = Number(params?.beneficios?.vr ?? 0);
  const plano = Number(params?.beneficios?.plano_saude ?? 0);

  const despesa = pctFrac(params?.despesas_adm_pct, 0.0983);
  const lucro = pctFrac(params?.lucro_pct, 0.0491);
  const impostos = pctFrac(params?.impostos_pct, 0.1065);

  const comercial: CommercialProposalInput = {
    cliente: opts.cliente,
    objeto: opts.objeto,
    prazoMeses,
    itens: itensProposta,
    custosInsumos: {
      custoMensalDimensionamento: totais.mensal,
      alimentacaoUnitaria: vr > 0 ? vr / 15.25 : 0,
      diasAlimentacaoMes: 15.25,
      planoSaudeUnitario: plano,
      caixaAssistenciaUnitaria: 0,
      valeTransporteUnitario: vt,
      seguroDeVidaUnitario: 0,
      treinamentoUnitario: 0,
      uniformesEPIsUnitario: 0,
      comunicacaoMovelUnitario: 0,
    },
    veiculos: [],
    bdi: {
      administracaoCentral: despesa,
      reajusteAnual: 0,
      despesasFinanceiras: 0,
      lucro,
    },
    tributos: {
      // Mantém breakdown clássico; a soma deve aproximar impostos_pct do bid
      cofins: impostos * 0.28,
      pis: impostos * 0.06,
      iss: impostos * 0.47,
      csll: impostos * 0.09,
      irpj: impostos * 0.1,
    },
  };

  const quadroValores: QuadroValorLinha[] = opts.itens.map((item) => {
    const calc = calcularLinhaItem(item);
    const qtd = Math.max(1, Number(calc.quantidade) || 1);
    const custo = calc.custoMensal;
    const ehAddon = itemEhAddonComercial(item);
    const { local, endereco } = parseLocalTrecho(item);
    const { escala, efetivo } = parseEscalaObs(String(item.observacoes ?? ""));
    const custoPosto =
      custo != null && qtd > 0 ? arredondarMoeda(custo / qtd) : null;
    const valorUnitario =
      !ehAddon && custoPosto != null
        ? arredondarMoeda(custoPosto * fatorPorDentro)
        : custoPosto;
    const reserva =
      !ehAddon && valorUnitario != null && reservaPorPosto > 0
        ? arredondarMoeda(reservaPorPosto)
        : ehAddon
          ? null
          : 0;
    const valorComReserva =
      valorUnitario != null
        ? arredondarMoeda(valorUnitario + (reserva ?? 0))
        : null;
    const totalLinha =
      ehAddon && custo != null
        ? arredondarMoeda(custo)
        : valorComReserva != null
          ? arredondarMoeda(valorComReserva * qtd)
          : null;

    return {
      descricao: String(item.item ?? item.nome ?? "Item"),
      grupo: String(item.grupo ?? ""),
      funcao: String(item.funcao ?? item.item ?? item.nome ?? ""),
      local,
      endereco,
      escala,
      quantidade: calc.quantidade,
      efetivo: efetivo != null && Number.isFinite(efetivo) ? efetivo : null,
      unidade: String(item.unidade ?? "UN"),
      custoMensal: custo,
      valorUnitario,
      reservaPorPosto: reserva,
      valorComReserva,
      totalLinha,
      ehAddon,
    };
  });

  // RESUMO Seguro = só postos (escala/efetivo da planilha). Escopo RFP sem escala
  // não vira "local" falso (entrega EPI, sistemas, etc.).
  const postosLinhas = quadroValores.filter(
    (l) =>
      !l.ehAddon &&
      Boolean(l.escala?.trim()) &&
      l.valorUnitario != null &&
      (l.quantidade == null || l.quantidade > 0)
  );
  // Reserva já vai por posto no quadro (layout Seguro); não repetir no rodapé.
  const addonsResumo = quadroValores.filter((l) => {
    if (!l.ehAddon) return false;
    if (
      reservaPorPosto > 0 &&
      /reserva t[eé]cnica/i.test(l.descricao)
    ) {
      return false;
    }
    return true;
  });
  const porLocalMap = new Map<
    string,
    { local: string; endereco: string; linhas: QuadroValorLinha[] }
  >();
  for (const l of postosLinhas) {
    const key = l.local || "Sem local";
    const cur = porLocalMap.get(key) ?? {
      local: key,
      endereco: l.endereco || "",
      linhas: [],
    };
    if (!cur.endereco && l.endereco) cur.endereco = l.endereco;
    cur.linhas.push(l);
    porLocalMap.set(key, cur);
  }
  const resumoPorLocal = [...porLocalMap.values()].map((g) => ({
    ...g,
    subtotal: arredondarMoeda(
      g.linhas.reduce((s, l) => s + (l.totalLinha ?? 0), 0)
    ),
  }));

  const alertas: string[] = [];
  if (!params) alertas.push("Sem parâmetros do bid — valores da proposta são provisórios.");
  else if (params.status !== "confirmed") {
    alertas.push(`Parâmetros do bid com status "${params.status}" — confirme antes do envio.`);
  }
  if (totais.pendentes > 0) {
    alertas.push(`${totais.pendentes} item(ns) do dimensionamento ainda pendentes.`);
  }

  return {
    comercial,
    tecnica: {
      cliente: opts.cliente,
      objeto: opts.objeto,
      uf: params?.uf ?? null,
      cidade: params?.city ?? null,
      cct: opts.insumos.cctNome,
      resumoEscopo: opts.resumoEscopo?.trim() || opts.objeto,
      funcoes: funcoesParams.map((f) => ({
        nome: f.nome,
        postos: f.quantidade_postos ?? null,
        escala: f.escala ?? null,
      })),
      premissas: opts.premissas ?? [],
      alertas,
    },
    quadroValores,
    resumoPorLocal,
    addonsResumo,
    formacao,
    prazoMeses,
    valorMensal,
    valorGlobal,
    pricingStatus: params?.status ?? null,
  };
}
