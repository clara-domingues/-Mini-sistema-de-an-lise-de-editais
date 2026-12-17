/**
 * Regras de composição salarial definidas na CCT.
 * Cargo pode complementar (kits/escala); percentuais vêm da CCT.
 */

export type RegraAdicionalNoturno = {
  /** OR: qualquer trecho na escala/função dispara. */
  quando_contem?: string[];
  /** AND: todos os trechos precisam aparecer (ex.: VIGILANTE + 24H). */
  quando_contem_todos?: string[];
  /** 1 = 100% do % noturno; 0.5 = parcial (posto 24h). */
  fator: number;
};

export type RegraAdicionalPorNome = {
  quando_nome_contem: string[];
  pct: number;
};

export type RegraAdicionalEspecial = RegraAdicionalPorNome & {
  /** Rótulo para detalhe/auditoria (ex.: SDF). */
  nome?: string;
};

export type RegrasComposicaoCct = {
  adicional_noturno_pct: number;
  adicional_noturno_regras: RegraAdicionalNoturno[];
  periculosidade_regras: RegraAdicionalPorNome[];
  insalubridade_regras: RegraAdicionalPorNome[];
  /**
   * Adicionais nomeados no cargo (ex.: SDF = pacote HE+DSR+intrajornada
   * da planilha comercial, expresso como % sobre o piso).
   */
  adicionais_especiais_regras: RegraAdicionalEspecial[];
  /**
   * Se true, usa max(CCT, cargo) para peric/insat.
   * Se false, CCT manda quando houver regra; senão cai no cargo.
   */
  preferir_maior_entre_cct_e_cargo: boolean;
};

export const REGRAS_COMPOSICAO_DEFAULT: RegrasComposicaoCct = {
  adicional_noturno_pct: 0,
  adicional_noturno_regras: [],
  periculosidade_regras: [],
  insalubridade_regras: [],
  adicionais_especiais_regras: [],
  preferir_maior_entre_cct_e_cargo: true,
};

/** Preset vigilância CE (Unimed / comercial Seguro). */
export const REGRAS_VIGILANCIA_CE: RegrasComposicaoCct = {
  adicional_noturno_pct: 20,
  adicional_noturno_regras: [
    { quando_contem: ["NOTURN"], fator: 1 },
    // 24h parcial só em vigilância (porteiro/CFTV 24h na Seguro quase não carrega noturno extra)
    {
      quando_contem_todos: ["VIGILANT", "24H"],
      fator: 0.5,
    },
    {
      quando_contem_todos: ["VIGILANCIA PATRIMONIAL", "24H"],
      fator: 0.5,
    },
  ],
  periculosidade_regras: [
    {
      quando_nome_contem: [
        "VIGILANTE",
        "VIGILANCIA PATRIMONIAL",
        "VIGILÂNCIA PATRIMONIAL",
      ],
      pct: 30,
    },
  ],
  insalubridade_regras: [],
  // SDF: na planilha Seguro abre HE+DSR+intrajornada (~100% do piso).
  adicionais_especiais_regras: [
    { quando_nome_contem: ["SDF"], pct: 100, nome: "SDF" },
  ],
  preferir_maior_entre_cct_e_cargo: true,
};

function norm(s: string) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function num(v: unknown, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x ?? "").trim()).filter(Boolean);
}

export function normalizarRegrasComposicao(
  raw: unknown
): RegrasComposicaoCct {
  if (!raw || typeof raw !== "object") {
    return { ...REGRAS_COMPOSICAO_DEFAULT };
  }
  const o = raw as Record<string, unknown>;

  const noturnoRegrasRaw = Array.isArray(o.adicional_noturno_regras)
    ? o.adicional_noturno_regras
    : [];
  const pericRaw = Array.isArray(o.periculosidade_regras)
    ? o.periculosidade_regras
    : [];
  const insatRaw = Array.isArray(o.insalubridade_regras)
    ? o.insalubridade_regras
    : [];
  const especiaisRaw = Array.isArray(o.adicionais_especiais_regras)
    ? o.adicionais_especiais_regras
    : [];

  return {
    adicional_noturno_pct: Math.max(0, num(o.adicional_noturno_pct, 0)),
    adicional_noturno_regras: noturnoRegrasRaw.map((r) => {
      const row = (r ?? {}) as Record<string, unknown>;
      return {
        quando_contem: asStringArray(row.quando_contem).map(norm),
        quando_contem_todos: asStringArray(row.quando_contem_todos).map(norm),
        fator: Math.max(0, num(row.fator, 1)),
      };
    }),
    periculosidade_regras: pericRaw.map((r) => {
      const row = (r ?? {}) as Record<string, unknown>;
      return {
        quando_nome_contem: asStringArray(row.quando_nome_contem).map(norm),
        pct: Math.max(0, num(row.pct, 0)),
      };
    }),
    insalubridade_regras: insatRaw.map((r) => {
      const row = (r ?? {}) as Record<string, unknown>;
      return {
        quando_nome_contem: asStringArray(row.quando_nome_contem).map(norm),
        pct: Math.max(0, num(row.pct, 0)),
      };
    }),
    adicionais_especiais_regras: especiaisRaw.map((r) => {
      const row = (r ?? {}) as Record<string, unknown>;
      return {
        quando_nome_contem: asStringArray(row.quando_nome_contem).map(norm),
        pct: Math.max(0, num(row.pct, 0)),
        nome: String(row.nome ?? "").trim() || undefined,
      };
    }),
    preferir_maior_entre_cct_e_cargo:
      o.preferir_maior_entre_cct_e_cargo === false ? false : true,
  };
}

function matchNome(
  regras: RegraAdicionalPorNome[],
  funcao: string
): number {
  const alvo = norm(funcao);
  let best = 0;
  for (const r of regras) {
    if (r.quando_nome_contem.some((t) => t && alvo.includes(t))) {
      best = Math.max(best, r.pct);
    }
  }
  return best;
}

function matchEspeciais(
  regras: RegraAdicionalEspecial[],
  funcao: string
): { pct: number; nomes: string[] } {
  const alvo = norm(funcao);
  let pct = 0;
  const nomes: string[] = [];
  for (const r of regras) {
    if (!r.quando_nome_contem.some((t) => t && alvo.includes(t))) continue;
    pct += r.pct;
    nomes.push(r.nome || r.quando_nome_contem[0] || "especial");
  }
  return { pct, nomes };
}

function matchNoturno(
  regras: RegraAdicionalNoturno[],
  escala: string,
  funcao: string
): number {
  const alvo = norm(`${escala} ${funcao}`);
  let bestFator = 0;
  for (const r of regras) {
    const ors = r.quando_contem ?? [];
    const ands = r.quando_contem_todos ?? [];
    const okOr = ors.length > 0 && ors.some((t) => t && alvo.includes(t));
    const okAnd =
      ands.length > 0 && ands.every((t) => t && alvo.includes(t));
    if (okOr || okAnd) {
      bestFator = Math.max(bestFator, r.fator);
    }
  }
  return bestFator;
}

export type AdicionaisResolvidos = {
  periculosidade_pct: number;
  insalubridade_pct: number;
  adicional_noturno_pct_efetivo: number;
  adicional_total_pct: number;
  detalhe: string[];
};

export function resolverAdicionaisComposicao(opts: {
  regras: RegrasComposicaoCct;
  funcao: string;
  escala: string;
  cargoPericulosidadePct?: number | null;
  cargoInsalubridadePct?: number | null;
}): AdicionaisResolvidos {
  const detalhe: string[] = [];
  const r = opts.regras;

  let peric = matchNome(r.periculosidade_regras, opts.funcao);
  let insat = matchNome(r.insalubridade_regras, opts.funcao);
  const cargoPeric = Math.max(0, Number(opts.cargoPericulosidadePct ?? 0) || 0);
  const cargoInsat = Math.max(0, Number(opts.cargoInsalubridadePct ?? 0) || 0);

  if (r.preferir_maior_entre_cct_e_cargo) {
    if (cargoPeric > peric) {
      detalhe.push(`periculosidade cargo ${cargoPeric}% > CCT ${peric}%`);
      peric = cargoPeric;
    } else if (peric > 0) {
      detalhe.push(`periculosidade CCT ${peric}%`);
    }
    if (cargoInsat > insat) {
      detalhe.push(`insalubridade cargo ${cargoInsat}% > CCT ${insat}%`);
      insat = cargoInsat;
    } else if (insat > 0) {
      detalhe.push(`insalubridade CCT ${insat}%`);
    }
  } else {
    if (peric <= 0 && cargoPeric > 0) peric = cargoPeric;
    else if (peric > 0) detalhe.push(`periculosidade CCT ${peric}%`);
    if (insat <= 0 && cargoInsat > 0) insat = cargoInsat;
    else if (insat > 0) detalhe.push(`insalubridade CCT ${insat}%`);
  }

  const fatorNoturno = matchNoturno(
    r.adicional_noturno_regras,
    opts.escala,
    opts.funcao
  );
  const noturnoEfetivo =
    fatorNoturno > 0 && r.adicional_noturno_pct > 0
      ? r.adicional_noturno_pct * fatorNoturno
      : 0;
  if (noturnoEfetivo > 0) {
    detalhe.push(
      `noturno ${noturnoEfetivo.toFixed(1).replace(".", ",")}% (fator ${fatorNoturno})`
    );
  }

  const especiais = matchEspeciais(
    r.adicionais_especiais_regras,
    opts.funcao
  );
  if (especiais.pct > 0) {
    detalhe.push(
      `${especiais.nomes.join("+")} ${especiais.pct.toFixed(1).replace(".", ",")}%`
    );
  }

  const adicional_total_pct =
    peric + insat + noturnoEfetivo + especiais.pct;
  return {
    periculosidade_pct: peric,
    insalubridade_pct: insat,
    adicional_noturno_pct_efetivo: noturnoEfetivo,
    adicional_total_pct,
    detalhe,
  };
}
