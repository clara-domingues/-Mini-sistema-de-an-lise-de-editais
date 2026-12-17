import ExcelJS from "exceljs";

/* =========================================================
   Exportação do dimensionamento para Excel (visual BidMaster)
   Usa SOMENTE os itens recebidos (extraídos do edital).
   Nada é lido de catálogo, de funções cadastradas ou de modelo.

   Abas:
   - DIMENSIONAMENTO: blocos por grupo/função, com fórmulas vivas.
   - PARAMETROS: UF, convenção e taxas editáveis. O preço final do
     RESUMO é calculado por fórmula a partir dessas células.
========================================================= */

export interface ItemExport {
  id?: string;
  item?: string;
  nome?: string;
  grupo?: string;
  unidade?: string | null;
  quantidade?: number | null;
  preco_unitario_estimado?: number | null;
  preco_unitario?: number | null;
  periodicidade?: string;
  depreciacao_meses?: number | null;
  requer_validacao?: boolean;
  funcao?: string | null;
  observacoes?: string;
}

export interface ParametrosExport {
  uf?: string | null;
  convencao?: string | null;
  despesas_pct?: number | null;
  impostos_pct?: number | null;
  lucro_pct?: number | null;
}

export interface ExportInput {
  titulo?: string | null;
  valorEstimado?: number | null;
  itens: ItemExport[];
  parametros?: ParametrosExport | null;
}

const CINZA = "FFE7E6E6";
const AMARELO = "FFFFF2CC";
const VERMELHO = "FFFF0000";
const AZUL_ENTRADA = "FFDDEBF7";
const BRL = '_("R$"* #,##0.00_);_("R$"* (#,##0.00);_("R$"* "-"??_);_(@_)';
const thin = { style: "thin" as const };
const BORDA = { top: thin, left: thin, bottom: thin, right: thin };

const NOME_ABA_PARAMETROS = "PARAMETROS";
const COL_TOTAL_ESQ = 5; // E
const ULTIMA_COLUNA = 11; // K

const ROTULO_GRUPO: Record<string, string> = {
  MAO_DE_OBRA: "MÃO DE OBRA",
  EPI: "EQUIPAMENTOS DE PROTEÇÃO INDIVIDUAL",
  EXAME: "EXAMES",
  TREINAMENTO: "TREINAMENTOS ESPECÍFICOS",
  UNIFORME: "UNIFORMES",
  MATERIAL: "MATERIAIS E INSUMOS",
  EQUIPAMENTO: "EQUIPAMENTOS",
  SERVICO: "SERVIÇOS",
  BENEFICIO: "BENEFÍCIOS",
  ENCARGO: "ENCARGOS",
  CUSTO_INDIRETO: "CUSTOS INDIRETOS",
  OUTRO: "OUTROS ITENS",
};

const ORDEM_ESQUERDA = [
  "MATERIAL", "EPI", "UNIFORME", "EQUIPAMENTO", "SERVICO",
  "BENEFICIO", "ENCARGO", "CUSTO_INDIRETO", "OUTRO",
];
const ORDEM_DIREITA = ["EXAME", "TREINAMENTO"];

const norm = (s: unknown) =>
  String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const nomeItem = (i: ItemExport) => String(i.item ?? i.nome ?? "").trim() || "Item sem descrição";
const qtd = (i: ItemExport) => num(i.quantidade);
// Preço zero = sem preço (mesma regra de lib/dimensionamento.ts)
const preco = (i: ItemExport) => {
  const p = num(i.preco_unitario_estimado) ?? num(i.preco_unitario);
  return p !== null && p > 0 ? p : null;
};
const pendente = (i: ItemExport) =>
  i.requer_validacao === true || qtd(i) === null || preco(i) === null;

function grupoDe(i: ItemExport): string {
  const g = String(i.grupo ?? "").toUpperCase();
  return ROTULO_GRUPO[g] ? g : "OUTRO";
}

/** Valor de "PERIODICIDADE / DEPREC. (MESES)": texto ou número de meses. */
function periodoCelula(i: ItemExport): string | number {
  switch (String(i.periodicidade ?? "MENSAL").toUpperCase()) {
    case "ANUAL": return 12;
    case "DEPRECIACAO": return num(i.depreciacao_meses) ?? "";
    case "UNICO": return "Único";
    case "POR_DEMANDA": return "Por demanda";
    default: return "Mensal";
  }
}

function agrupar(itens: ItemExport[]) {
  const m = new Map<string, ItemExport[]>();
  for (const it of itens) {
    const g = grupoDe(it);
    m.set(g, [...(m.get(g) ?? []), it]);
  }
  return m;
}

function estilo(
  cell: ExcelJS.Cell,
  o: { bold?: boolean; size?: number; fill?: string; color?: string; align?: "left" | "center" | "right"; fmt?: string; wrap?: boolean } = {},
) {
  cell.font = { name: "Calibri", size: o.size ?? 11, bold: o.bold ?? false, color: o.color ? { argb: o.color } : undefined };
  if (o.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: o.fill } };
  cell.alignment = { horizontal: o.align ?? "center", vertical: "middle", wrapText: o.wrap ?? false };
  cell.border = BORDA;
  if (o.fmt) cell.numFmt = o.fmt;
}

function mesclar(ws: ExcelJS.Worksheet, r1: number, c1: number, r2: number, c2: number, texto: string, o: Parameters<typeof estilo>[1]) {
  ws.mergeCells(r1, c1, r2, c2);
  const cell = ws.getCell(r1, c1);
  cell.value = texto;
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) estilo(ws.getCell(r, c), o);
}

/**
 * Tabela larga (A:E): descrição, quant., valor unit., periodicidade, mensal.
 * Retorna a próxima linha livre e a célula do total.
 */
function tabelaLarga(ws: ExcelJS.Worksheet, linha: number, grupo: string, itens: ItemExport[], sufixo = "") {
  mesclar(ws, linha, 1, linha, 5, ROTULO_GRUPO[grupo] + sufixo, { bold: true, fill: CINZA });
  linha++;
  ["DESCRIÇÃO", "QUANT.", "VALOR UNIT.", "PERIODICIDADE / DEPREC. (MESES)", "VALOR MENSAL UNITÁRIO"].forEach((t, k) => {
    estilo(ws.getCell(linha, k + 1), { bold: true, wrap: true });
    ws.getCell(linha, k + 1).value = t;
  });
  ws.getRow(linha).height = 32;
  linha++;

  const ini = linha;
  for (const it of itens) {
    const r = linha++;
    estilo(ws.getCell(r, 1), { fill: AMARELO, align: "left", wrap: true });
    ws.getCell(r, 1).value = nomeItem(it) + (it.unidade ? ` (${it.unidade})` : "");
    estilo(ws.getCell(r, 2), { color: VERMELHO });
    ws.getCell(r, 2).value = qtd(it);
    estilo(ws.getCell(r, 3), { color: VERMELHO, align: "left", fmt: BRL });
    ws.getCell(r, 3).value = preco(it);
    estilo(ws.getCell(r, 4), { color: VERMELHO });
    ws.getCell(r, 4).value = periodoCelula(it);
    estilo(ws.getCell(r, 5), { color: VERMELHO, align: "left", fmt: BRL });
    ws.getCell(r, 5).value = {
      formula: `IF(OR(B${r}="",C${r}=""),"",IF(ISNUMBER(D${r}),IF(D${r}>0,B${r}*C${r}/D${r},""),IF(D${r}="Mensal",B${r}*C${r},"")))`,
    };
  }
  const fim = linha - 1;
  const rt = linha++;
  for (let c = 1; c <= 3; c++) estilo(ws.getCell(rt, c));
  estilo(ws.getCell(rt, 4), { bold: true, fill: CINZA });
  ws.getCell(rt, 4).value = "TOTAL";
  estilo(ws.getCell(rt, 5), { bold: true, fill: CINZA, color: VERMELHO, align: "left", fmt: BRL });
  ws.getCell(rt, 5).value = { formula: `SUM(E${ini}:E${fim})` };
  return { proxima: linha + 1, total: `E${rt}` };
}

/**
 * Tabela estreita (G:K): exames e treinamentos.
 * Agora com coluna de QUANT.: alterar a quantidade no Excel recalcula.
 */
function tabelaEstreita(ws: ExcelJS.Worksheet, linha: number, grupo: string, itens: ItemExport[], sufixo = "") {
  mesclar(ws, linha, 7, linha, 11, ROTULO_GRUPO[grupo] + sufixo, { bold: true, fill: CINZA });
  linha++;
  ["DESCRIÇÃO", "QUANT.", "VALOR UNIT.", "DEPRECIAÇÃO (MESES)", "VALOR MENSAL UNITÁRIO"].forEach((t, k) => {
    estilo(ws.getCell(linha, 7 + k), { bold: true, wrap: true });
    ws.getCell(linha, 7 + k).value = t;
  });
  ws.getRow(linha).height = 32;
  linha++;

  const ini = linha;
  for (const it of itens) {
    const r = linha++;
    estilo(ws.getCell(r, 7), { fill: AMARELO, align: "left", wrap: true });
    ws.getCell(r, 7).value = nomeItem(it);
    estilo(ws.getCell(r, 8), { color: VERMELHO });
    ws.getCell(r, 8).value = qtd(it);
    estilo(ws.getCell(r, 9), { color: VERMELHO, align: "left", fmt: BRL });
    ws.getCell(r, 9).value = preco(it);
    estilo(ws.getCell(r, 10), { color: VERMELHO });
    const p = periodoCelula(it);
    ws.getCell(r, 10).value = typeof p === "number" ? p : "";
    estilo(ws.getCell(r, 11), { color: VERMELHO, align: "left", fmt: BRL });
    ws.getCell(r, 11).value = { formula: `IF(OR(H${r}="",I${r}="",N(J${r})<=0),"",H${r}*I${r}/J${r})` };
  }
  const fim = linha - 1;
  const rt = linha++;
  for (let c = 7; c <= 9; c++) estilo(ws.getCell(rt, c));
  estilo(ws.getCell(rt, 10), { bold: true, fill: CINZA });
  ws.getCell(rt, 10).value = "TOTAL";
  estilo(ws.getCell(rt, 11), { bold: true, fill: CINZA, color: VERMELHO, align: "left", fmt: BRL });
  ws.getCell(rt, 11).value = { formula: `SUM(K${ini}:K${fim})` };
  return { proxima: linha + 1, total: `K${rt}` };
}

/** Aba de parâmetros: células azuis são de entrada; o RESUMO usa estas células. */
function criarAbaParametros(wb: ExcelJS.Workbook, p: ParametrosExport) {
  const ws = wb.addWorksheet(NOME_ABA_PARAMETROS, { views: [{ showGridLines: false }] });
  ws.getColumn(1).width = 44;
  ws.getColumn(2).width = 28;
  ws.getColumn(3).width = 60;

  mesclar(ws, 1, 1, 1, 3, "PARÂMETROS DO DIMENSIONAMENTO (altere as células azuis)", {
    bold: true, size: 14, fill: CINZA,
  });

  const linhas: Array<[string, string | number | null, string, string?]> = [
    ["UF de execução", p.uf ?? "", "Estado onde o serviço será prestado."],
    ["Convenção coletiva aplicável", p.convencao ?? "", "Sindicato / convenção do estado (piso, benefícios)."],
    ["Despesas administrativas (%)", p.despesas_pct ?? 0, "Ex.: 2,32.", "0.00"],
    ["Tributos (%) - soma ISS+PIS+COFINS+IRPJ+CSLL", p.impostos_pct ?? 0, "Ex.: 16,25 (5 + 1,65 + 7,6 + 1 + 1).", "0.00"],
    ["Margem de lucro (%)", p.lucro_pct ?? 0, "Ex.: 1.", "0.00"],
  ];

  linhas.forEach(([rotulo, valor, obs, fmt], idx) => {
    const r = 3 + idx;
    estilo(ws.getCell(r, 1), { bold: true, align: "left" });
    ws.getCell(r, 1).value = rotulo;
    estilo(ws.getCell(r, 2), { fill: AZUL_ENTRADA, align: "left", fmt });
    ws.getCell(r, 2).value = valor;
    estilo(ws.getCell(r, 3), { align: "left", wrap: true });
    ws.getCell(r, 3).value = obs;
  });

  const nota = ws.getCell(9, 1);
  nota.value =
    "Preço final POR DENTRO = custo mensal ÷ (1 − (despesas% + tributos% + lucro%) ÷ 100). Mesmo método da planilha de custos da Seguro.";
  nota.font = { name: "Calibri", size: 9, italic: true };
}

const refParametro = (linha: number) => `${NOME_ABA_PARAMETROS}!$B$${linha}`;

export async function gerarPlanilhaDimensionamento(input: ExportInput): Promise<ExcelJS.Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "BidMaster AI";
  const ws = wb.addWorksheet("DIMENSIONAMENTO", { views: [{ showGridLines: false }] });
  [48, 12, 16, 22, 20, 4, 38, 12, 16, 18, 20].forEach((w, k) => (ws.getColumn(k + 1).width = w));

  const itens = (input.itens ?? []).filter((i) => i && nomeItem(i));
  const totais: string[] = [];

  criarAbaParametros(wb, input.parametros ?? {});

  mesclar(ws, 1, 1, 3, ULTIMA_COLUNA, input.titulo?.trim() ? `ITENS DO EDITAL – ${input.titulo.trim()}` : "ITENS DO EDITAL", {
    bold: true, size: 16, fill: CINZA, wrap: true,
  });
  let linha = 5;

  // Funções = itens de MÃO DE OBRA vindos do edital
  const funcoes = itens.filter((i) => grupoDe(i) === "MAO_DE_OBRA");
  const demais = itens.filter((i) => grupoDe(i) !== "MAO_DE_OBRA");

  const donoDe = (i: ItemExport) => {
    const f = norm(i.funcao);
    if (!f) return -1;
    return funcoes.findIndex((fn) => {
      const n = norm(nomeItem(fn));
      return n === f || n.includes(f) || f.includes(n);
    });
  };

  const gerais = demais.filter((i) => donoDe(i) === -1);

  // 1) Itens gerais do edital (sem função associada)
  const gGerais = agrupar(gerais);
  for (const g of [...ORDEM_ESQUERDA, ...ORDEM_DIREITA]) {
    const lista = gGerais.get(g);
    if (!lista?.length) continue;
    const r = tabelaLarga(ws, linha, g, lista);
    totais.push(r.total);
    linha = r.proxima;
  }

  // 2) Um bloco por função citada no edital
  funcoes.forEach((fn, idx) => {
    const meus = demais.filter((i) => donoDe(i) === idx);
    const esc = (fn.observacoes ?? "").replace(/^Escala\/jornada:\s*/i, "").trim();
    mesclar(ws, linha, 1, linha + 2, ULTIMA_COLUNA, `${nomeItem(fn).toUpperCase()}${esc ? ` - ${esc.toUpperCase()}` : ""}`, {
      bold: true, size: 16, fill: CINZA, wrap: true,
    });
    linha += 4;

    const postos = qtd(fn);
    if (postos !== null) {
      mesclar(ws, linha, 1, linha, 2, "Quantidade de postos", { bold: true, align: "left" });
      mesclar(ws, linha, 3, linha, 3, String(postos), { bold: true, color: VERMELHO });
      linha += 2;
    }

    const g = agrupar(meus);
    let yEsq = linha, yDir = linha;
    for (const k of ORDEM_ESQUERDA) {
      const l = g.get(k);
      if (!l?.length) continue;
      const r = tabelaLarga(ws, yEsq, k, l);
      totais.push(r.total); yEsq = r.proxima;
    }
    for (const k of ORDEM_DIREITA) {
      const l = g.get(k);
      if (!l?.length) continue;
      const r = tabelaEstreita(ws, yDir, k, l, ` - ${nomeItem(fn).toUpperCase()}`);
      totais.push(r.total); yDir = r.proxima;
    }
    linha = Math.max(yEsq, yDir, linha) + (meus.length ? 0 : 1);
  });

  // 3) Resumo (preço final por fórmula, a partir da aba PARAMETROS)
  const pend = itens.filter(pendente).length;
  mesclar(ws, linha, 1, linha, 5, "RESUMO DO DIMENSIONAMENTO", { bold: true, fill: CINZA });
  linha++;

  const linhaResumo = (rotulo: string, valor: ExcelJS.CellValue, fmt?: string): number => {
    const r = linha;
    mesclar(ws, r, 1, r, 4, rotulo, { bold: true, align: "left" });
    const c = ws.getCell(r, COL_TOTAL_ESQ);
    estilo(c, { bold: true, color: VERMELHO, align: "right", fmt });
    c.value = valor;
    linha++;
    return r;
  };

  linhaResumo("Valor estimado do edital", input.valorEstimado ?? null, BRL);
  const rCusto = linhaResumo(
    "Custo mensal calculado",
    totais.length ? { formula: totais.join("+") } : 0,
    BRL,
  );
  linhaResumo(
    "Preço final mensal (por dentro: despesas, tributos e lucro)",
    {
      formula: `IF((N(${refParametro(5)})+N(${refParametro(6)})+N(${refParametro(7)}))>=100,"",E${rCusto}/(1-(N(${refParametro(5)})+N(${refParametro(6)})+N(${refParametro(7)}))/100))`,
    },
    BRL,
  );
  linhaResumo("Itens pendentes de validação", pend);

  const nota = ws.getCell(linha, 1);
  nota.value =
    "Os totais somam apenas itens com quantidade e preço informados. Só constam itens exigidos pelo edital. Taxas, UF e convenção: aba PARAMETROS.";
  nota.font = { name: "Calibri", size: 9 };

  return wb.xlsx.writeBuffer();
}
