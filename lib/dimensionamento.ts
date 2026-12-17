/**
 * Motor único de dimensionamento do BidMaster AI.
 *
 * TODAS as regras de cálculo ficam aqui. Front (planilha), APIs (gerar, salvar,
 * agente) e exportação devem importar daqui, para nunca divergirem.
 *
 * Regras:
 * - Quantidade: número >= 0. Vazio/inválido = null (pendente).
 * - Preço unitário: número > 0. Zero é tratado como "sem preço" (pendente).
 * - MENSAL: qtd × preço
 * - ANUAL: qtd × preço ÷ 12
 * - DEPRECIACAO: qtd × preço ÷ meses de depreciação
 * - UNICO / POR_DEMANDA: não entram no custo mensal (aparecem à parte nos totais)
 */

/* =========================================================
   TIPOS E CONSTANTES
========================================================= */

export type TipoLinha = "EPI" | "EXAME" | "TREINAMENTO";

export const GRUPOS_VALIDOS = [
  "MAO_DE_OBRA",
  "EPI",
  "EXAME",
  "TREINAMENTO",
  "UNIFORME",
  "MATERIAL",
  "EQUIPAMENTO",
  "SERVICO",
  "BENEFICIO",
  "ENCARGO",
  "CUSTO_INDIRETO",
  "OUTRO",
] as const;

export type GrupoCusto = (typeof GRUPOS_VALIDOS)[number];

export const PERIODICIDADES_VALIDAS = [
  "MENSAL",
  "ANUAL",
  "UNICO",
  "POR_DEMANDA",
  "DEPRECIACAO",
] as const;

export type PeriodicidadeCusto = (typeof PERIODICIDADES_VALIDAS)[number];

export type OrigemItem =
  | "catalogo"
  | "edital"
  | "edital+catalogo"
  | "manual"
  | "assistente"
  | "calculado"
  | "planilha_aberta"
  | "planilha_aberta_comercial";

const GRUPO_LEGADO: Record<string, GrupoCusto> = {
  EXAMES: "EXAME",
  TREINAMENTOS: "TREINAMENTO",
  UNIFORMES: "UNIFORME",
  MATERIAIS: "MATERIAL",
  EQUIPAMENTOS: "EQUIPAMENTO",
  SERVICOS: "SERVICO",
  BENEFICIOS: "BENEFICIO",
  ENCARGOS: "ENCARGO",
  CUSTOS_INDIRETOS: "CUSTO_INDIRETO",
  OUTROS: "OUTRO",
};

/** Item de dimensionamento (formato único usado no front, nas APIs e no Excel). */
export interface ItemUniversal {
  id?: string;
  catalog_item_id?: string | null;
  item?: string;
  nome?: string;
  grupo?: GrupoCusto | string;
  tipo?: string;
  categoria?: string | null;
  unidade?: string | null;
  quantidade?: number | null;
  quantidade_padrao?: number | null;
  preco_unitario?: number | null;
  preco_unitario_estimado?: number | null;
  subtotal?: number | null;
  custo_mensal?: number | null;
  periodicidade?: PeriodicidadeCusto | string;
  depreciacao_meses?: number | null;
  justificativa?: string;
  origem?: OrigemItem | string;
  requer_validacao?: boolean;
  funcao?: string | null;
  role_id?: string | null;
  observacoes?: string;
  pagina_origem?: string | null;
  trecho_origem?: string | null;
  fornecido_por?: string | null;
  [chave: string]: unknown;
}

/** Alias mantido por compatibilidade com código antigo. */
export type ItemDimensionamento = ItemUniversal;

export interface ResultadoItem {
  quantidade: number | null;
  precoUnitario: number | null;
  subtotal: number | null;
  custoMensal: number | null;
  motivosPendencia: string[];
  pendente: boolean;
}

export interface TotaisItens {
  /** Soma dos subtotais (qtd × preço) de todos os itens completos. */
  estimado: number;
  /** Soma do custo mensal (MENSAL, ANUAL÷12, DEPRECIACAO). */
  mensal: number;
  /** Soma dos itens de periodicidade ÚNICO. */
  unico: number;
  /** Soma dos itens POR DEMANDA. */
  porDemanda: number;
  pendentes: number;
  total: number;
}

export interface FormacaoPreco {
  percentual_lucro: number;
  percentual_impostos: number;
  percentual_despesas_administrativas: number;
  custo_total_mensal: number;
  preco_final_mensal: number;
}

/* =========================================================
   NÚMEROS E FORMATAÇÃO
========================================================= */

export function numeroValido(valor: unknown): valor is number {
  return typeof valor === "number" && Number.isFinite(valor);
}

export function numeroSeguro(valor: unknown): number {
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function arredondarMoeda(valor: number): number {
  if (!Number.isFinite(valor)) return 0;
  return Math.round((valor + Number.EPSILON) * 100) / 100;
}

export const brl = (valor: number): string =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    numeroValido(valor) ? valor : 0,
  );

/** Converte para número >= 0, ou null se vazio/inválido. Aceita "12,5". */
export function paraNumeroOuNull(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n =
    typeof valor === "number"
      ? valor
      : Number(String(valor).trim().replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** Preço só é válido se for > 0. Zero = sem preço. */
export function precoValidoOuNull(valor: unknown): number | null {
  const n = paraNumeroOuNull(valor);
  return n !== null && n > 0 ? n : null;
}

/** Primeiro preço > 0 da lista (pula null, vazio e zero). */
export function primeiroPrecoValido(...valores: unknown[]): number | null {
  for (const v of valores) {
    const n = precoValidoOuNull(v);
    if (n !== null) return n;
  }
  return null;
}

export function gerarId(prefixo = "item"): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${prefixo}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/* =========================================================
   NORMALIZAÇÃO
========================================================= */

export function normalizarGrupo(valor: unknown): GrupoCusto {
  const s = String(valor ?? "").toUpperCase();
  if ((GRUPOS_VALIDOS as readonly string[]).includes(s)) return s as GrupoCusto;
  return GRUPO_LEGADO[s] ?? "OUTRO";
}

export function normalizarPeriodicidade(valor: unknown): PeriodicidadeCusto {
  const s = String(valor ?? "").toUpperCase();
  return (PERIODICIDADES_VALIDAS as readonly string[]).includes(s)
    ? (s as PeriodicidadeCusto)
    : "MENSAL";
}

export function quantidadeDoItem(item: ItemUniversal): number | null {
  return paraNumeroOuNull(item.quantidade ?? item.quantidade_padrao);
}

export function precoDoItem(item: ItemUniversal): number | null {
  return primeiroPrecoValido(item.preco_unitario_estimado, item.preco_unitario);
}

/** Normaliza campos (sem recalcular totais). Garante id. */
export function normalizarItem(item: ItemUniversal): ItemUniversal {
  const nome = String(item.item ?? item.nome ?? "").trim() || "Item sem descrição";
  const quantidade = quantidadeDoItem(item);
  const preco = precoDoItem(item);
  const grupo = normalizarGrupo(item.grupo ?? item.tipo);

  return {
    ...item,
    id: typeof item.id === "string" && item.id ? item.id : gerarId(),
    catalog_item_id: item.catalog_item_id ?? null,
    item: nome,
    nome,
    grupo,
    tipo: item.tipo ?? "Não classificado",
    categoria: item.categoria ?? grupo.toLowerCase(),
    unidade: String(item.unidade ?? "").trim() || "UN",
    quantidade: quantidade,
    quantidade_padrao: quantidade,
    preco_unitario_estimado: preco,
    preco_unitario: preco,
    periodicidade: normalizarPeriodicidade(item.periodicidade),
    depreciacao_meses: paraNumeroOuNull(item.depreciacao_meses),
    justificativa: item.justificativa ?? "",
    origem: item.origem ?? "manual",
    requer_validacao: item.requer_validacao === true,
  };
}

/* =========================================================
   CÁLCULO DE ITEM
========================================================= */

/**
 * Custo mensal equivalente. Retorna null quando não se aplica ao mensal
 * (ÚNICO e POR_DEMANDA) ou faltam dados (depreciação sem meses).
 */
export function calcularCustoMensal(
  quantidade: number | null,
  precoUnitario: number | null,
  periodicidade: PeriodicidadeCusto,
  depreciacaoMeses?: number | null,
): number | null {
  if (quantidade === null || precoUnitario === null) return null;
  const subtotal = quantidade * precoUnitario;

  switch (periodicidade) {
    case "MENSAL":
      return arredondarMoeda(subtotal);
    case "ANUAL":
      return arredondarMoeda(subtotal / 12);
    case "DEPRECIACAO": {
      const meses = paraNumeroOuNull(depreciacaoMeses);
      return meses !== null && meses > 0
        ? arredondarMoeda(subtotal / meses)
        : null;
    }
    default:
      return null;
  }
}

export function calcularLinhaItem(item: ItemUniversal): ResultadoItem {
  const quantidade = quantidadeDoItem(item);
  const precoUnitario = precoDoItem(item);
  const periodicidade = normalizarPeriodicidade(item.periodicidade);

  const subtotal =
    quantidade !== null && precoUnitario !== null
      ? arredondarMoeda(quantidade * precoUnitario)
      : null;

  const custoMensal = calcularCustoMensal(
    quantidade,
    precoUnitario,
    periodicidade,
    item.depreciacao_meses,
  );

  const motivos: string[] = [];
  if (quantidade === null) motivos.push("quantidade");
  if (precoUnitario === null) motivos.push("preço");
  if (periodicidade === "DEPRECIACAO") {
    const meses = paraNumeroOuNull(item.depreciacao_meses);
    if (meses === null || meses <= 0) motivos.push("meses de depreciação");
  }

  return {
    quantidade,
    precoUnitario,
    subtotal,
    custoMensal,
    motivosPendencia: motivos,
    pendente: motivos.length > 0 || item.requer_validacao === true,
  };
}

/** Normaliza e grava subtotal/custo_mensal calculados (nunca confia no cliente). */
export function prepararItemParaSalvar(item: ItemUniversal): ItemUniversal {
  const n = normalizarItem(item);
  const r = calcularLinhaItem(n);
  return { ...n, subtotal: r.subtotal, custo_mensal: r.custoMensal };
}

export function totaisItens(itens: ItemUniversal[]): TotaisItens {
  let estimado = 0;
  let mensal = 0;
  let unico = 0;
  let porDemanda = 0;
  let pendentes = 0;

  for (const item of itens) {
    const r = calcularLinhaItem(item);
    const per = normalizarPeriodicidade(item.periodicidade);

    if (r.pendente) pendentes++;
    if (r.subtotal !== null) estimado += r.subtotal;
    if (r.custoMensal !== null) mensal += r.custoMensal;
    if (r.subtotal !== null && per === "UNICO") unico += r.subtotal;
    if (r.subtotal !== null && per === "POR_DEMANDA") porDemanda += r.subtotal;
  }

  return {
    estimado: arredondarMoeda(estimado),
    mensal: arredondarMoeda(mensal),
    unico: arredondarMoeda(unico),
    porDemanda: arredondarMoeda(porDemanda),
    pendentes,
    total: itens.length,
  };
}

/* =========================================================
   LEITURA DO QUE ESTÁ SALVO (aceita os 2 formatos)
========================================================= */

/**
 * A coluna `itens` de edital_dimensionamentos pode conter:
 *  - um array de itens (formato antigo da geração), ou
 *  - um objeto { itens: [...] } (formato do salvar / formato atual).
 * Esta função aceita os dois.
 */
export function extrairItensSalvos(bruto: unknown): ItemUniversal[] {
  if (Array.isArray(bruto)) return bruto as ItemUniversal[];
  if (
    bruto !== null &&
    typeof bruto === "object" &&
    Array.isArray((bruto as { itens?: unknown }).itens)
  ) {
    return (bruto as { itens: ItemUniversal[] }).itens;
  }
  return [];
}

/* =========================================================
   FORMAÇÃO DE PREÇO
========================================================= */

/**
 * Formação de preço "POR DENTRO" (método da planilha de custos da Seguro).
 *
 * Despesas administrativas, lucro e tributos são percentuais do PREÇO FINAL,
 * não do custo. Por isso:
 *
 *   preço = custo direto ÷ (1 − (despesas% + lucro% + tributos%) ÷ 100)
 *
 * Conferido contra a planilha ASG 12x36 Diurno (Fortaleza/CE):
 *   custo direto 8.815,69 ÷ (1 − 19,57%) = 10.960,70 (preço mensal do posto).
 *
 * `percentualImpostos` deve ser a SOMA dos tributos (ISS + PIS + COFINS + IRPJ + CSLL).
 * Se a soma dos percentuais chegar a 100% ou mais, o preço é indefinido (retorna 0).
 */
export function calcularFormacaoPreco(
  custoMensal: number,
  percentualDespesasAdministrativas: number,
  percentualImpostos: number,
  percentualLucro: number,
): FormacaoPreco {
  const custo = numeroSeguro(custoMensal);
  const despesas = numeroSeguro(percentualDespesasAdministrativas);
  const impostos = numeroSeguro(percentualImpostos);
  const lucro = numeroSeguro(percentualLucro);

  const somaPct = despesas + impostos + lucro;
  const precoFinal = somaPct < 100 ? custo / (1 - somaPct / 100) : 0;

  return {
    percentual_lucro: lucro,
    percentual_impostos: impostos,
    percentual_despesas_administrativas: despesas,
    custo_total_mensal: arredondarMoeda(custo),
    preco_final_mensal: arredondarMoeda(precoFinal),
  };
}

/* =========================================================
   COMPATIBILIDADE COM A PLANILHA ANTIGA (EPI / EXAME / TREINAMENTO)
========================================================= */

export interface LinhaCalc {
  tipo: TipoLinha;
  quantidade_padrao: number;
  valor_unit: number;
  preco_override?: number | null;
  depreciacao_meses: number;
}

export const precoEfetivo = (linha: LinhaCalc): number => {
  const preco =
    linha.preco_override !== null && linha.preco_override !== undefined
      ? linha.preco_override
      : linha.valor_unit;
  return numeroValido(preco) ? preco : 0;
};

export const valorMensal = (linha: LinhaCalc): number => {
  const depreciacao = numeroSeguro(linha.depreciacao_meses);
  if (depreciacao <= 0) return 0;
  return arredondarMoeda(
    (numeroSeguro(linha.quantidade_padrao) * precoEfetivo(linha)) / depreciacao,
  );
};

export const somaPorTipo = <T extends LinhaCalc>(
  linhas: T[],
  tipo: TipoLinha,
): number =>
  arredondarMoeda(
    linhas
      .filter((l) => l.tipo === tipo)
      .reduce((total, l) => total + valorMensal(l), 0),
  );
