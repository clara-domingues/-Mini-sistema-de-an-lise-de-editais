import ExcelJS from "exceljs";
import {
  calcularLinhaItem,
  type ItemUniversal,
} from "@/lib/dimensionamento";
import type { BidPricingParams } from "@/lib/bid-pricing-params";
import { somaEncargosPct } from "@/lib/aplicar-insumos-bid";

/**
 * Contrato V1 de carga Novati (BidMaster → arquivo de precificação).
 *
 * A Spec Seguro define a planilha/CSV como integração da V1, mas não fixa
 * o layout oficial do ERP. Este mapa é o contrato interno ajustável —
 * quando a Seguro fornecer o template Novati, alinhar COLUNAS_* abaixo.
 */
export const NOVATI_LAYOUT_VERSION = "bidmaster-novati-v1";

export type NovatiExportInput = {
  bidId: string;
  titulo?: string | null;
  cliente?: string | null;
  itens: ItemUniversal[];
  params?: BidPricingParams | null;
  cctNome?: string | null;
};

const COLUNAS_PARAMETROS = [
  "layout_version",
  "bid_id",
  "titulo",
  "cliente",
  "uf",
  "cidade",
  "categoria",
  "cct",
  "sindicato",
  "piso_mensal",
  "encargos_pct_total",
  "vt",
  "vr",
  "va",
  "plano_saude",
  "despesa_adm_pct",
  "impostos_pct",
  "lucro_pct",
  "status_params",
] as const;

const COLUNAS_POSTOS = [
  "bid_id",
  "funcao",
  "quantidade_postos",
  "escala",
  "piso_mensal",
  "uf",
  "cidade",
  "cct",
] as const;

const COLUNAS_ITENS = [
  "bid_id",
  "funcao",
  "grupo",
  "item",
  "unidade",
  "quantidade",
  "preco_unitario",
  "periodicidade",
  "depreciacao_meses",
  "custo_mensal",
  "origem",
  "catalog_item_id",
  "requer_validacao",
  "observacoes",
] as const;

function csvEscape(value: unknown): string {
  if (value == null) return "";
  const s = String(value);
  if (/[;"\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(
  headers: readonly string[],
  rows: Array<Record<string, unknown>>
): string {
  const lines = [headers.join(";")];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(";"));
  }
  // BOM para Excel BR abrir UTF-8 corretamente
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

function nomeItem(item: ItemUniversal) {
  return String(item.item ?? item.nome ?? "").trim() || "Sem descrição";
}

export function montarLinhasNovati(input: NovatiExportInput) {
  const p = input.params;
  const encargosPct = p ? somaEncargosPct(p.encargos ?? {}) : 0;

  const parametros: Record<string, unknown>[] = [
    {
      layout_version: NOVATI_LAYOUT_VERSION,
      bid_id: input.bidId,
      titulo: input.titulo ?? "",
      cliente: input.cliente ?? "",
      uf: p?.uf ?? "",
      cidade: p?.city ?? "",
      categoria: p?.categoria ?? "",
      cct: input.cctNome ?? "",
      sindicato: p?.sindicato ?? "",
      piso_mensal: p?.piso_mensal ?? "",
      encargos_pct_total: encargosPct || "",
      vt: p?.beneficios?.vt ?? "",
      vr: p?.beneficios?.vr ?? "",
      va: p?.beneficios?.va ?? "",
      plano_saude: p?.beneficios?.plano_saude ?? "",
      despesa_adm_pct: p?.despesas_adm_pct ?? "",
      impostos_pct: p?.impostos_pct ?? "",
      lucro_pct: p?.lucro_pct ?? "",
      status_params: p?.status ?? "",
    },
  ];

  const funcoes = p?.funcoes?.length
    ? p.funcoes
    : Array.from(
        new Set(
          input.itens
            .map((i) => String(i.funcao ?? "").trim())
            .filter(Boolean)
        )
      ).map((nome) => ({ nome, quantidade_postos: 1, escala: null }));

  const postos = funcoes.map((f) => ({
    bid_id: input.bidId,
    funcao: f.nome,
    quantidade_postos: f.quantidade_postos ?? 1,
    escala: f.escala ?? "",
    piso_mensal: p?.piso_mensal ?? "",
    uf: p?.uf ?? "",
    cidade: p?.city ?? "",
    cct: input.cctNome ?? "",
  }));

  const itens = input.itens
    .filter((i) => nomeItem(i))
    .map((item) => {
      const calc = calcularLinhaItem(item);
      return {
        bid_id: input.bidId,
        funcao: item.funcao ?? "",
        grupo: item.grupo ?? "",
        item: nomeItem(item),
        unidade: item.unidade ?? "UN",
        quantidade: calc.quantidade ?? "",
        preco_unitario: calc.precoUnitario ?? "",
        periodicidade: item.periodicidade ?? "MENSAL",
        depreciacao_meses: item.depreciacao_meses ?? "",
        custo_mensal: calc.custoMensal ?? "",
        origem: item.origem ?? "",
        catalog_item_id: item.catalog_item_id ?? "",
        requer_validacao: item.requer_validacao ? "SIM" : "NAO",
        observacoes: item.observacoes ?? item.justificativa ?? "",
      };
    });

  return { parametros, postos, itens };
}

export function gerarCsvNovati(input: NovatiExportInput): {
  parametros: string;
  postos: string;
  itens: string;
  pacote: string;
} {
  const linhas = montarLinhasNovati(input);
  const parametros = toCsv(COLUNAS_PARAMETROS, linhas.parametros);
  const postos = toCsv(COLUNAS_POSTOS, linhas.postos);
  const itens = toCsv(COLUNAS_ITENS, linhas.itens);

  // Pacote único: três blocos separados por marcador (fácil de fatiar)
  const pacote =
    `\uFEFF# NOVATI_BLOCO=PARAMETROS; layout=${NOVATI_LAYOUT_VERSION}\r\n` +
    parametros.replace(/^\uFEFF/, "") +
    `\r\n# NOVATI_BLOCO=POSTOS\r\n` +
    postos.replace(/^\uFEFF/, "") +
    `\r\n# NOVATI_BLOCO=ITENS\r\n` +
    itens.replace(/^\uFEFF/, "");

  return { parametros, postos, itens, pacote };
}

export async function gerarXlsxNovati(
  input: NovatiExportInput
): Promise<ExcelJS.Buffer> {
  const linhas = montarLinhasNovati(input);
  const wb = new ExcelJS.Workbook();
  wb.creator = "BidMaster AI";
  wb.created = new Date();

  const leia = wb.addWorksheet("LEIA-ME");
  leia.getColumn(1).width = 100;
  [
    `Carga Novati — ${NOVATI_LAYOUT_VERSION}`,
    "Contrato V1 BidMaster → precificação (Spec Seguro: planilha/CSV como integração).",
    "Abas: PARAMETROS (cabeçalho do bid/CCT), POSTOS (funções), ITENS (dimensionamento).",
    "Quando a Seguro fornecer o layout oficial do Novati, ajustar lib/exportNovati.ts.",
    "Separador CSV equivalente: ponto-e-vírgula (;), UTF-8 com BOM.",
  ].forEach((t, i) => {
    leia.getCell(i + 1, 1).value = t;
  });

  function sheetFrom(
    name: string,
    headers: readonly string[],
    rows: Array<Record<string, unknown>>
  ) {
    const ws = wb.addWorksheet(name);
    headers.forEach((h, i) => {
      ws.getColumn(i + 1).width = Math.min(28, Math.max(12, h.length + 2));
      ws.getCell(1, i + 1).value = h;
      ws.getCell(1, i + 1).font = { bold: true };
    });
    rows.forEach((row, r) => {
      headers.forEach((h, c) => {
        ws.getCell(r + 2, c + 1).value =
          row[h] === "" || row[h] == null ? null : (row[h] as ExcelJS.CellValue);
      });
    });
  }

  sheetFrom("PARAMETROS", COLUNAS_PARAMETROS, linhas.parametros);
  sheetFrom("POSTOS", COLUNAS_POSTOS, linhas.postos);
  sheetFrom("ITENS", COLUNAS_ITENS, linhas.itens);

  return wb.xlsx.writeBuffer();
}
