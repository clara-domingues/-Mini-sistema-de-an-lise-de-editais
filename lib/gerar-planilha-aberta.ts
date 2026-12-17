/**
 * Gera planilha aberta (custo por posto) no BidMaster.
 * Substitui o Excel manual Seguro: volumetria + CCT/piso + encargos (+ kits).
 */
import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import {
  arredondarMoeda,
  type ItemUniversal,
} from "@/lib/dimensionamento";
import {
  ENCARGOS_DEFAULT,
  normalizarBeneficios,
  normalizarEncargos,
  type BidPricingEncargos,
  type BidPricingParams,
} from "@/lib/bid-pricing-params";
import {
  somaEncargosPct,
  type InsumosBid,
} from "@/lib/aplicar-insumos-bid";
import {
  montarLinhasVolumetria,
  type LinhaVolumetria,
} from "@/lib/exportVolumetria";
import { itemEhAddonComercial } from "@/lib/formacao-comercial";
import {
  normalizarRegrasComposicao,
  resolverAdicionaisComposicao,
  type RegrasComposicaoCct,
} from "@/lib/cct-regras-composicao";

export const PLANILHA_ABERTA_LAYOUT_VERSION = "bidmaster-planilha-aberta-v1";

export type CctInsumo = {
  id?: string;
  name?: string | null;
  piso_mensal?: number | null;
  encargos?: BidPricingEncargos | Record<string, unknown> | null;
  beneficios?: Record<string, unknown> | null;
  notes?: string | null;
  regras_composicao?: RegrasComposicaoCct | Record<string, unknown> | null;
};

export type PostoPlanilhaGerado = {
  qtdPostos: number;
  cargo: string;
  local: string;
  endereco: string;
  escala: string;
  efetivoPorPosto: number;
  salarioBase: number;
  salarioTotal: number;
  totalRemuneracao: number;
  encargos: number;
  montante: number;
  /** Custo mensal por posto (montante). */
  custoMensalPorPosto: number;
  pisoOrigem: string;
  roleId: string | null;
  adicionais_pct: number;
  adicionais_detalhe: string;
};

export type GerarPlanilhaAbertaInput = {
  bidId: string;
  titulo?: string | null;
  cliente?: string | null;
  itens: ItemUniversal[];
  insumos: InsumosBid;
  cct?: CctInsumo | null;
  /** Se informada (ex.: volumetria confirmada), manda no motor em vez de reparsear itens. */
  linhasVolumetria?: LinhaVolumetria[] | null;
};

export type GerarPlanilhaAbertaResult = {
  posts: PostoPlanilhaGerado[];
  itens: ItemUniversal[];
  totalMontante: number;
  totalPostos: number;
  encargosPct: number;
  avisos: string[];
};

const thin = { style: "thin" as const };
const BORDA = { top: thin, left: thin, bottom: thin, right: thin };

function texto(v: unknown) {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function norm(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Extrai mapa de pisos embutido nas notes da CCT (engenharia reversa / cadastro). */
export function parsePisosPorFuncao(notes: string | null | undefined): Record<string, number> {
  if (!notes) return {};
  const m = notes.match(/Pisos:\s*(\{[\s\S]*\})/i);
  if (!m) return {};
  try {
    const obj = JSON.parse(m[1]) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(obj)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[norm(k)] = n;
    }
    return out;
  } catch {
    return {};
  }
}

/** Heurística Seguro: 24h ≈ 4, 12x36 ≈ 2, comercial diurno ≈ 1. */
export function estimarEfetivoPorEscala(escala: string, cargo = ""): number {
  const s = norm(`${escala} ${cargo}`);
  if (!s.trim()) return 1;
  if (/1 EFETIVO|COM 1 EFETIVO/.test(s)) return 1;
  if (/24H|24 H|19H00 AS 7H00 - 7H00|7H00 AS 19H00 - 19H00/.test(s)) return 4;
  if (/12X36|12 X 36/.test(s)) return 2;
  if (/44H|SEG A SEX|SEG A SAB|5X2|6X1/.test(s)) return 1;
  if (/NOTURN/.test(s) && /12/.test(s)) return 2;
  return 1;
}

function matchRole(funcao: string, roles: InsumosBid["roles"]) {
  const alvo = norm(funcao);
  if (!alvo) return null;
  const exact = roles.find((r) => norm(r.nome) === alvo);
  if (exact) return exact;
  // Evita falso positivo (ex.: cargo "Supervisor" de limpeza em "VIGILANTE SUPERVISOR").
  const candidatos = roles
    .map((r) => ({ r, n: norm(r.nome) }))
    .filter(({ n }) => {
      if (!n || n.length < 6) return false;
      if (alvo === n) return true;
      if (alvo.startsWith(n) && n.length / alvo.length >= 0.7) return true;
      if (n.startsWith(alvo) && alvo.length / n.length >= 0.7) return true;
      return false;
    })
    .sort((a, b) => b.n.length - a.n.length);
  return candidatos[0]?.r ?? null;
}

const STOP_PISO = new Set([
  "COM",
  "DE",
  "DA",
  "DO",
  "DAS",
  "DOS",
  "A",
  "AS",
  "E",
  "OU",
  "PARA",
]);

function tokensPiso(s: string) {
  return norm(s)
    .split(/[^A-Z0-9]+/)
    .filter((t) => t.length > 1 && !STOP_PISO.has(t));
}

/** Score de família/escala para casar função do edital com chave de piso da CCT. */
export function scoreMatchPiso(funcao: string, chavePiso: string): number {
  const f = norm(funcao);
  const k = norm(chavePiso);
  if (!f || !k) return -Infinity;
  if (f === k) return 10000 + k.length;
  if (f.includes(k) && k.length >= 8) return 5000 + k.length;
  if (k.includes(f) && f.length >= 8) return 4000 + f.length;

  let s = 0;
  const ft = tokensPiso(f);
  const kt = tokensPiso(k);
  s += ft.filter((t) => kt.includes(t)).length * 12;

  const has = (t: string, re: RegExp) => re.test(t);
  if (has(f, /CFTV/) && has(k, /CFTV/)) s += 60;
  if (has(f, /ELETRIC/) && has(k, /ELETRIC/)) s += 60;
  if (has(f, /SUPERVISOR/) && has(k, /SUPERVISOR/)) s += 50;
  if (has(f, /PATRIMONIAL/) && has(k, /PATRIMONIAL/)) s += 50;
  if (
    has(f, /VIGILANT/) &&
    has(k, /VIGILANT/) &&
    !has(k, /SUPERVISOR|PATRIMONIAL/)
  ) {
    s += 55;
  }
  if (
    has(f, /PORTEIRO|CONTROLADOR|RECEPCIONISTA/) &&
    has(k, /PORTEIRO|CONTROLADOR/)
  ) {
    s += 50;
  }
  if (has(f, /24H/) && has(k, /24H/)) s += 25;
  if (has(f, /12X36/) && has(k, /12X36/)) s += 25;
  if (has(f, /NOTURN/) && has(k, /NOTURN/)) s += 20;
  if (has(f, /DIURN/) && has(k, /DIURN/)) s += 20;
  if (has(f, /SEG A SEX/) && has(k, /SEG A SEX/)) s += 20;
  if (has(f, /SEG A SAB/) && has(k, /SEG A SEX|44H|PORTEIRO/)) s += 15;
  if (has(f, /44H/) && has(k, /44H/)) s += 20;

  if (has(f, /CFTV/) && !has(k, /CFTV/)) s -= 120;
  if (has(k, /CFTV/) && !has(f, /CFTV/)) s -= 120;
  if (has(k, /SUPERVISOR/) && !has(f, /SUPERVISOR/)) s -= 100;
  if (has(k, /PATRIMONIAL/) && !has(f, /PATRIMONIAL/)) s -= 80;
  if (has(f, /VIGILANT/) && has(k, /PORTEIRO|CFTV|ELETRIC/)) s -= 100;
  if (
    has(f, /PORTEIRO|CONTROLADOR|RECEPCIONISTA/) &&
    has(k, /VIGILANT|CFTV/)
  ) {
    s -= 100;
  }
  if (has(f, /ELETRIC/) && !has(k, /ELETRIC/)) s -= 100;
  return s;
}

function resolverSalarioBase(opts: {
  funcao: string;
  pisosMap: Record<string, number>;
  params: BidPricingParams | null;
  cct: CctInsumo | null | undefined;
}): { salario: number; origem: string } {
  const key = norm(opts.funcao);
  if (opts.pisosMap[key]) {
    return { salario: opts.pisosMap[key], origem: "cct.notes.pisos" };
  }

  const ranked = Object.entries(opts.pisosMap)
    .map(([k, salario]) => ({
      k,
      salario,
      score: scoreMatchPiso(opts.funcao, k),
    }))
    .filter((r) => r.score >= 40)
    .sort((a, b) => b.score - a.score || b.k.length - a.k.length);

  if (ranked[0]) {
    return {
      salario: ranked[0].salario,
      origem: `cct.notes.pisos~${ranked[0].k}`,
    };
  }

  const pisoParams = Number(opts.params?.piso_mensal ?? 0);
  if (pisoParams > 0) {
    return { salario: pisoParams, origem: "bid_pricing_params.piso" };
  }
  const pisoCct = Number(opts.cct?.piso_mensal ?? 0);
  if (pisoCct > 0) {
    return { salario: pisoCct, origem: "cct.piso_mensal" };
  }
  return { salario: 0, origem: "ausente" };
}

function encargosEfetivos(
  params: BidPricingParams | null,
  cct: CctInsumo | null | undefined
) {
  const fromParams = normalizarEncargos(
    params?.encargos ?? ENCARGOS_DEFAULT
  );
  const fromCct = normalizarEncargos(
    (cct?.encargos as BidPricingEncargos) ?? ENCARGOS_DEFAULT
  );
  const pctParams = somaEncargosPct(fromParams);
  const pctCct = somaEncargosPct(fromCct);
  // Prefere a composição com fator mais completo (CCT E2E traz ~83%).
  if (pctCct >= pctParams) {
    return { encargos: fromCct, pct: pctCct, origem: "cct" as const };
  }
  return { encargos: fromParams, pct: pctParams, origem: "params" as const };
}

function beneficiosMensaisPorCabeca(
  params: BidPricingParams | null,
  cct: CctInsumo | null | undefined
) {
  const b = normalizarBeneficios(
    Object.keys(params?.beneficios ?? {}).length
      ? params?.beneficios
      : cct?.beneficios
  );
  return (b.vt ?? 0) + (b.vr ?? 0) + (b.va ?? 0) + (b.plano_saude ?? 0);
}

export function montarPlanilhaAbertaDoBid(
  input: GerarPlanilhaAbertaInput
): GerarPlanilhaAbertaResult {
  const avisos: string[] = [];
  const params = input.insumos.params;
  const pisosMap = parsePisosPorFuncao(input.cct?.notes);
  const regras = normalizarRegrasComposicao(input.cct?.regras_composicao);
  const { pct: encargosPct, origem: encOrigem } = encargosEfetivos(
    params,
    input.cct
  );
  const benCabeca = beneficiosMensaisPorCabeca(params, input.cct);

  if (!params) {
    avisos.push("Sem bid_pricing_params — usando só CCT/cadastros.");
  }
  if (Object.keys(pisosMap).length === 0) {
    avisos.push(
      "CCT sem mapa de pisos por função nas notes — usando piso único."
    );
  }
  {
    const encUsado =
      encOrigem === "cct"
        ? normalizarEncargos(
            (input.cct?.encargos as BidPricingEncargos) ?? ENCARGOS_DEFAULT
          )
        : normalizarEncargos(params?.encargos ?? ENCARGOS_DEFAULT);
    const pacoteNome = encUsado.pacote
      ? `${encUsado.pacote.nome} ${encUsado.pacote.versao}`
      : "sem pacote";
    avisos.push(
      `Encargos ${encargosPct.toFixed(2).replace(".", ",")}% (fonte: ${encOrigem} · ${pacoteNome}).`
    );
  }
  if (
    regras.adicional_noturno_pct > 0 ||
    regras.periculosidade_regras.length > 0
  ) {
    avisos.push(
      `Regras CCT: noturno ${regras.adicional_noturno_pct}% · ${regras.periculosidade_regras.length} regra(s) de periculosidade.`
    );
  } else {
    avisos.push(
      "CCT sem regras_composicao — usando só adicionais do cargo (se houver)."
    );
  }

  const linhasConfirmadas = (input.linhasVolumetria ?? []).filter(
    (l) => String(l.funcao || "").trim().length > 0
  );
  const linhas: LinhaVolumetria[] =
    linhasConfirmadas.length > 0
      ? linhasConfirmadas.map((l, i) => ({ ...l, sequencia: i + 1 }))
      : montarLinhasVolumetria({
          bidId: input.bidId,
          itens: input.itens,
          params,
        });

  if (linhasConfirmadas.length > 0) {
    avisos.push(
      `Volumetria confirmada: ${linhas.length} linha(s) (não depende do Excel Seguro).`
    );
  }

  if (linhas.length === 0) {
    avisos.push("Nenhuma linha de volumetria encontrada.");
    return {
      posts: [],
      itens: [],
      totalMontante: 0,
      totalPostos: 0,
      encargosPct,
      avisos,
    };
  }

  const posts: PostoPlanilhaGerado[] = [];

  for (const linha of linhas) {
    const qtd = Math.max(1, Number(linha.quantidade_postos ?? 1) || 1);
    const role = matchRole(linha.funcao, input.insumos.roles);
    const { salario, origem: pisoOrigem } = resolverSalarioBase({
      funcao: linha.funcao,
      pisosMap,
      params,
      cct: input.cct,
    });

    if (!(salario > 0)) {
      avisos.push(`Sem piso para "${linha.funcao}" — linha omitida do custo.`);
      continue;
    }

    const efetivo =
      linha.efetivo_por_posto && linha.efetivo_por_posto > 0
        ? linha.efetivo_por_posto
        : estimarEfetivoPorEscala(linha.escala, linha.funcao);

    const adicionais = resolverAdicionaisComposicao({
      regras,
      funcao: linha.funcao,
      escala: linha.escala,
      cargoPericulosidadePct: role?.periculosidade_pct,
      cargoInsalubridadePct: role?.insalubridade_pct,
    });
    const adicionalPct = adicionais.adicional_total_pct;
    const salarioComAdicional = arredondarMoeda(
      salario * (1 + adicionalPct / 100)
    );
    const remPorCabeca = arredondarMoeda(salarioComAdicional + benCabeca);
    const totalRemuneracao = arredondarMoeda(remPorCabeca * efetivo);
    const encargosValor = arredondarMoeda(
      (totalRemuneracao * encargosPct) / 100
    );
    const montante = arredondarMoeda(totalRemuneracao + encargosValor);
    const salarioTotal = arredondarMoeda(salario * efetivo);

    posts.push({
      qtdPostos: qtd,
      cargo: linha.funcao,
      local: linha.local,
      endereco: linha.endereco,
      escala: linha.escala,
      efetivoPorPosto: efetivo,
      salarioBase: arredondarMoeda(salario),
      salarioTotal,
      totalRemuneracao,
      encargos: encargosValor,
      montante,
      custoMensalPorPosto: montante,
      pisoOrigem,
      roleId: role?.id ?? null,
      adicionais_pct: adicionalPct,
      adicionais_detalhe: adicionais.detalhe.join("; "),
    });
  }

  const itens: ItemUniversal[] = posts.map((p) => ({
    id: `planilha-aberta-gerada-${randomUUID().slice(0, 8)}`,
    item: p.local ? `${p.cargo} — ${p.local}` : p.cargo,
    nome: p.local ? `${p.cargo} — ${p.local}` : p.cargo,
    grupo: "MAO_DE_OBRA",
    tipo: "Posto de trabalho",
    categoria: "mao_de_obra",
    unidade: "posto",
    quantidade: p.qtdPostos,
    preco_unitario: p.custoMensalPorPosto,
    preco_unitario_estimado: p.custoMensalPorPosto,
    periodicidade: "MENSAL",
    funcao: p.cargo,
    origem: "calculado",
    role_id: p.roleId,
    requer_validacao: params?.status !== "confirmed",
    observacoes: [
      p.escala ? `Escala ${p.escala}` : null,
      `Efetivo/posto ${p.efetivoPorPosto}`,
      `Base R$ ${p.salarioBase}`,
      `Montante/posto R$ ${p.montante}`,
      `Piso: ${p.pisoOrigem}`,
      p.adicionais_pct > 0
        ? `Adicionais ${p.adicionais_pct.toFixed(1)}% (${p.adicionais_detalhe || "CCT/cargo"})`
        : null,
      `Gerado BidMaster ${PLANILHA_ABERTA_LAYOUT_VERSION}`,
    ]
      .filter(Boolean)
      .join(" · "),
    trecho_origem: [p.local, p.endereco].filter(Boolean).join(" | ") || null,
    fornecido_por: "contratada",
  }));

  // Kits dos cargos (custo mensal separado — não entra no montante MO)
  const kitsAplicados = new Set<string>();
  for (const p of posts) {
    const role = input.insumos.roles.find((r) => r.id === p.roleId);
    if (!role) continue;
    for (const kit of role.items) {
      const preco =
        kit.preco_override ?? kit.estimated_price ?? kit.unit_price;
      if (preco == null || !(preco > 0)) continue;
      const key = `${role.id}|${kit.item_id}|${p.cargo}`;
      if (kitsAplicados.has(key)) continue;
      kitsAplicados.add(key);
      const dep = kit.depreciacao_override;
      itens.push({
        id: `kit-aberta-${randomUUID().slice(0, 8)}`,
        catalog_item_id: kit.item_id,
        item: kit.name,
        grupo: /EPI/i.test(kit.type || "")
          ? "EPI"
          : /EXAME/i.test(kit.type || "")
            ? "EXAME"
            : /TREIN/i.test(kit.type || "")
              ? "TREINAMENTO"
              : "MATERIAL",
        funcao: p.cargo,
        unidade: "UN",
        quantidade: arredondarMoeda(kit.quantidade_padrao * p.qtdPostos),
        preco_unitario: preco,
        preco_unitario_estimado: preco,
        periodicidade: dep != null && dep > 0 ? "DEPRECIACAO" : "MENSAL",
        depreciacao_meses: dep != null && dep > 0 ? dep : null,
        origem: "catalogo",
        role_id: role.id,
        requer_validacao: true,
        observacoes: `Kit do cargo ${role.nome} (planilha aberta gerada)`,
      });
    }
  }

  const totalMontante = arredondarMoeda(
    posts.reduce((s, p) => s + p.montante * p.qtdPostos, 0)
  );
  const totalPostos = posts.reduce((s, p) => s + p.qtdPostos, 0);

  return {
    posts,
    itens,
    totalMontante,
    totalPostos,
    encargosPct,
    avisos,
  };
}

/** Troca MO vinda de planilha/edital pelos postos gerados; mantém demais itens não-MO. */
export function mesclarPlanilhaAbertaGerada(
  itensAtuais: ItemUniversal[],
  gerados: ItemUniversal[]
): ItemUniversal[] {
  const manter = itensAtuais.filter((i) => {
    if (itemEhAddonComercial(i)) return false;
    const g = String(i.grupo || "").toUpperCase();
    if (g === "MAO_DE_OBRA") return false;
    if (i.origem === "planilha_aberta" || i.origem === "calculado") {
      // kits calculados antigos de MO-related podem ficar; preferimos regenerar kits novos
      if (String(i.observacoes || "").includes("Kit do cargo")) return false;
    }
    return true;
  });
  return [...gerados, ...manter];
}

export async function gerarXlsxPlanilhaAberta(
  input: GerarPlanilhaAbertaInput & { resultado?: GerarPlanilhaAbertaResult }
): Promise<Buffer> {
  const resultado = input.resultado ?? montarPlanilhaAbertaDoBid(input);
  const wb = new ExcelJS.Workbook();
  wb.creator = "BidMaster";
  wb.created = new Date();

  const meta = wb.addWorksheet("META");
  meta.getColumn(1).width = 28;
  meta.getColumn(2).width = 60;
  for (const [k, v] of [
    ["layout_version", PLANILHA_ABERTA_LAYOUT_VERSION],
    ["bid_id", input.bidId],
    ["titulo", input.titulo ?? ""],
    ["cliente", input.cliente ?? ""],
    ["cct", input.cct?.name ?? input.insumos.cctNome ?? ""],
    ["encargos_pct", resultado.encargosPct],
    ["total_postos", resultado.totalPostos],
    ["total_montante", resultado.totalMontante],
    ["gerado_em", new Date().toISOString()],
    ["avisos", resultado.avisos.join(" | ")],
  ] as Array<[string, string | number]>) {
    const row = meta.addRow([k, v]);
    row.getCell(1).font = { bold: true };
  }

  const ws = wb.addWorksheet("SEGURO");
  ws.views = [{ state: "frozen", ySplit: 1 }];
  const headers = [
    "QTD POSTOS",
    "Cargo",
    "LOCAL",
    "ENDEREÇO",
    "ESCALA",
    "EFETIVO",
    "SALÁRIO BASE",
    "SALÁRIO",
    "TOTAL REMUNERAÇÃO",
    "ENCARGOS",
    "TOTAL MONTANTE",
  ];
  const headerRow = ws.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF1F4E79" },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.border = BORDA;
  });

  const BRL = '#,##0.00';
  for (const p of resultado.posts) {
    const row = ws.addRow([
      p.qtdPostos,
      p.cargo,
      p.local,
      p.endereco,
      p.escala,
      p.efetivoPorPosto,
      p.salarioBase,
      p.salarioTotal,
      p.totalRemuneracao,
      p.encargos,
      p.montante,
    ]);
    row.eachCell((cell, col) => {
      cell.border = BORDA;
      if (col >= 7) cell.numFmt = BRL;
    });
  }

  const tot = ws.addRow([
    resultado.totalPostos,
    "TOTAL",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    resultado.totalMontante,
  ]);
  tot.eachCell((cell) => {
    cell.font = { bold: true };
    cell.border = BORDA;
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFFF2CC" },
    };
  });
  tot.getCell(11).numFmt = BRL;

  const widths = [12, 36, 32, 40, 28, 10, 14, 14, 18, 14, 16];
  widths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
