/**
 * Parser estruturado da planilha aberta Seguro (layout Unimed / comercial).
 * Lê colunas: QTD POSTOS | Cargo | LOCAL | ENDEREÇO | ESCALA | EFETIVO |
 * SALÁRIO BASE | … | TOTAL REMUNERAÇÃO | ENCARGOS | TOTAL MONTANTE
 */
import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import type { ItemUniversal } from "@/lib/dimensionamento";
import { arredondarMoeda } from "@/lib/dimensionamento";

export type PostoPlanilhaAberta = {
  qtdPostos: number;
  cargo: string;
  local: string;
  endereco: string;
  escala: string;
  efetivoPorPosto: number | null;
  salarioBase: number | null;
  salarioTotal: number | null;
  totalRemuneracao: number | null;
  encargos: number | null;
  montante: number | null;
  /** Custo mensal por posto (montante ÷ qtd postos), preferido para precificar. */
  custoMensalPorPosto: number | null;
};

export type ParsePlanilhaAbertaResult = {
  ok: boolean;
  posts: PostoPlanilhaAberta[];
  itens: ItemUniversal[];
  avisos: string[];
  sheetName: string | null;
  totalMontante: number;
  totalPostos: number;
};

function cellNum(v: unknown): number | null {
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "object") {
    const o = v as { result?: unknown; text?: unknown };
    if (o.result != null) return cellNum(o.result);
    if (o.text != null) return cellNum(o.text);
  }
  const n = Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    const o = v as {
      richText?: Array<{ text?: string }>;
      text?: string;
      result?: unknown;
    };
    if (o.richText) return o.richText.map((t) => t.text || "").join("").trim();
    if (o.text) return String(o.text).trim();
    if (o.result != null) return cellText(o.result);
  }
  return String(v).trim();
}

function normHeader(s: string) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

type ColMap = {
  qtd: number;
  cargo: number;
  local: number;
  endereco: number;
  escala: number;
  efetivo: number;
  salarioBase: number;
  salarioTotal: number;
  remuneracao: number;
  encargos: number;
  montante: number;
};

function detectarCabecalho(ws: ExcelJS.Worksheet): { row: number; cols: ColMap } | null {
  const maxScan = Math.min(ws.rowCount || 30, 40);
  for (let r = 1; r <= maxScan; r++) {
    const row = ws.getRow(r);
    const headers = new Map<number, string>();
    row.eachCell({ includeEmpty: false }, (cell, col) => {
      const t = normHeader(cellText(cell.value));
      if (t) headers.set(col, t);
    });
    const values = [...headers.values()].join(" | ");
    if (!/QTD.*POSTO|POSTOS/.test(values)) continue;
    if (!/CARGO|FUNCAO|FUNÇÃO/.test(values)) continue;

    const find = (...preds: RegExp[]) => {
      for (const [col, h] of headers) {
        if (preds.some((p) => p.test(h))) return col;
      }
      return -1;
    };

    const cols: ColMap = {
      qtd: find(/^QTD/, /POSTO/),
      cargo: find(/^CARGO$/, /^FUNCAO$/, /^FUNÇÃO$/),
      local: find(/^LOCAL$/),
      endereco: find(/ENDERE/),
      escala: find(/ESCALA/, /HORARIO/, /HORÁRIO/),
      efetivo: find(/EFETIVO/),
      salarioBase: find(/SALARIO BASE/, /SALÁRIO BASE/),
      salarioTotal: find(/^SALARIO$/, /^SALÁRIO$/),
      remuneracao: find(/TOTAL REMUNER/, /REMUNERACAO/, /REMUNERAÇÃO/),
      encargos: find(/ENCARGO/),
      montante: find(/TOTAL MONTANTE/, /MONTANTE/),
    };

    // Fallback layout Seguro clássico (colunas 1–18)
    if (cols.qtd < 0) cols.qtd = 1;
    if (cols.cargo < 0) cols.cargo = 2;
    if (cols.local < 0) cols.local = 3;
    if (cols.endereco < 0) cols.endereco = 4;
    if (cols.escala < 0) cols.escala = 5;
    if (cols.efetivo < 0) cols.efetivo = 6;
    if (cols.salarioBase < 0) cols.salarioBase = 7;
    if (cols.salarioTotal < 0) cols.salarioTotal = 8;
    if (cols.remuneracao < 0) cols.remuneracao = 16;
    if (cols.encargos < 0) cols.encargos = 17;
    if (cols.montante < 0) cols.montante = 18;

    return { row: r, cols };
  }
  return null;
}

function sheetParecePlanilhaAberta(ws: ExcelJS.Worksheet) {
  const name = normHeader(ws.name || "");
  if (/SEGURO|ABERTA|POSTO|DIMENSION/.test(name)) return true;
  return detectarCabecalho(ws) != null;
}

export function parseWorkbookPlanilhaAberta(
  workbook: ExcelJS.Workbook,
  fonteNome = "planilha"
): ParsePlanilhaAbertaResult {
  const avisos: string[] = [];
  const candidatas = workbook.worksheets.filter(sheetParecePlanilhaAberta);
  const sheets =
    candidatas.length > 0 ? candidatas : workbook.worksheets.slice(0, 1);

  const posts: PostoPlanilhaAberta[] = [];
  let sheetName: string | null = null;

  for (const ws of sheets) {
    const header = detectarCabecalho(ws);
    if (!header) {
      avisos.push(`Aba "${ws.name}": cabeçalho de planilha aberta não reconhecido.`);
      continue;
    }
    sheetName = ws.name;
    const { cols } = header;

    for (let r = header.row + 1; r <= (ws.rowCount || 0); r++) {
      const row = ws.getRow(r);
      const cargo = cellText(row.getCell(cols.cargo).value);
      if (!cargo) continue;
      if (/^(total|subtotal|soma)/i.test(cargo)) continue;

      const qtdPostos = cellNum(row.getCell(cols.qtd).value) ?? 0;
      if (!(qtdPostos > 0)) continue;

      // No layout Seguro, SALÁRIO / REMUNERAÇÃO / MONTANTE são POR POSTO
      // (SALÁRIO = base × efetivo do posto). QTD POSTOS multiplica depois.
      const montante = cellNum(row.getCell(cols.montante).value);
      const remuneracao = cellNum(row.getCell(cols.remuneracao).value);
      const custoMensalPorPosto =
        montante != null
          ? arredondarMoeda(montante)
          : remuneracao != null
            ? arredondarMoeda(remuneracao)
            : cellNum(row.getCell(cols.salarioBase).value);

      posts.push({
        qtdPostos,
        cargo,
        local: cellText(row.getCell(cols.local).value),
        endereco: cellText(row.getCell(cols.endereco).value),
        escala: cellText(row.getCell(cols.escala).value),
        efetivoPorPosto: cellNum(row.getCell(cols.efetivo).value),
        salarioBase: cellNum(row.getCell(cols.salarioBase).value),
        salarioTotal: cellNum(row.getCell(cols.salarioTotal).value),
        totalRemuneracao: remuneracao,
        encargos: cellNum(row.getCell(cols.encargos).value),
        montante,
        custoMensalPorPosto,
      });
    }

    if (posts.length > 0) break;
  }

  const itens: ItemUniversal[] = posts.map((p, i) => {
    const preco = p.custoMensalPorPosto;
    return {
      id: `planilha-aberta-${i + 1}-${randomUUID().slice(0, 8)}`,
      item: p.local ? `${p.cargo} — ${p.local}` : p.cargo,
      nome: p.local ? `${p.cargo} — ${p.local}` : p.cargo,
      grupo: "MAO_DE_OBRA",
      tipo: "Posto de trabalho",
      categoria: "mao_de_obra",
      unidade: "posto",
      quantidade: p.qtdPostos,
      preco_unitario: preco,
      preco_unitario_estimado: preco,
      periodicidade: "MENSAL",
      funcao: p.cargo,
      origem: "planilha_aberta",
      requer_validacao: false,
      observacoes: [
        p.escala ? `Escala ${p.escala}` : null,
        p.efetivoPorPosto != null ? `Efetivo/posto ${p.efetivoPorPosto}` : null,
        p.salarioBase != null ? `Base R$ ${p.salarioBase}` : null,
        p.montante != null ? `Montante/posto R$ ${p.montante}` : null,
        `Fonte: ${fonteNome}`,
      ]
        .filter(Boolean)
        .join(" · "),
      trecho_origem: [p.local, p.endereco].filter(Boolean).join(" | ") || null,
      fornecido_por: "contratada",
    };
  });

  const totalMontante = arredondarMoeda(
    posts.reduce(
      (s, p) => s + (p.custoMensalPorPosto || 0) * p.qtdPostos,
      0
    )
  );
  const totalPostos = posts.reduce((s, p) => s + p.qtdPostos, 0);

  return {
    ok: posts.length > 0,
    posts,
    itens,
    avisos,
    sheetName,
    totalMontante,
    totalPostos,
  };
}

export async function parsePlanilhaAbertaBuffer(
  buffer: Buffer,
  fonteNome = "planilha.xlsx"
): Promise<ParsePlanilhaAbertaResult> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(
    buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]
  );
  return parseWorkbookPlanilhaAberta(workbook, fonteNome);
}

/**
 * Mescla postos da planilha aberta com itens da IA:
 * - MO estruturada substitui MO genérica da IA / insumos calculados
 * - Mantém equipamentos, treinamentos etc. vindos da IA
 */
export function mesclarItensPlanilhaComIa(
  itensIa: ItemUniversal[],
  itensPlanilha: ItemUniversal[]
): ItemUniversal[] {
  if (itensPlanilha.length === 0) return itensIa;

  const resto = itensIa.filter((i) => {
    const g = String(i.grupo || "").toUpperCase();
    if (g === "MAO_DE_OBRA") return false;
    if (g === "ENCARGO" && i.origem === "calculado") return false;
    if (g === "BENEFICIO" && i.origem === "calculado") return false;
    if (i.origem === "calculado" && /^sal[aá]rio base/i.test(String(i.item || ""))) {
      return false;
    }
    return true;
  });

  return [...itensPlanilha, ...resto];
}
