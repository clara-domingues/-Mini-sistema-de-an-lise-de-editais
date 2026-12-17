export type BidPricingStatus = "suggested" | "confirmed" | "edited";

export type BidPricingBeneficios = {
  vt?: number;
  vr?: number;
  va?: number;
  plano_saude?: number;
  outros?: string;
};

export type BidPricingEncargos = {
  fgts_pct?: number;
  inss_patronal_pct?: number;
  rat_pct?: number;
  terceiros_pct?: number;
  decimo_terceiro_pct?: number;
  ferias_pct?: number;
  terco_ferias_pct?: number;
  aviso_previo_pct?: number;
  outros_pct?: number;
  outros_descricao?: string;
  /** Metadados do pacote versionado (ver lib/encargos-pacote.ts). */
  pacote?: { nome: string; versao: string; fonte?: string };
  /** Breakdown do bloco outros_pct. */
  outros_itens?: { codigo: string; nome: string; pct: number }[];
};

export type BidPricingFuncao = {
  nome: string;
  quantidade_postos?: number | null;
  escala?: string | null;
  trecho?: string | null;
};

export type BidPricingParams = {
  id: string;
  tenant_id: string;
  bid_id: string;
  status: BidPricingStatus;
  cct_id: string | null;
  uf: string | null;
  city: string | null;
  categoria: string | null;
  sindicato: string | null;
  piso_mensal: number | null;
  beneficios: BidPricingBeneficios;
  encargos: BidPricingEncargos;
  despesas_adm_pct: number | null;
  impostos_pct: number | null;
  lucro_pct: number | null;
  /** Add-ons comerciais (reserva/equip/escopo/manuais) — ver lib/addons-comerciais.ts */
  addons_comerciais?: import("@/lib/addons-comerciais").AddonsComerciais;
  funcoes: BidPricingFuncao[];
  evidence: Record<string, unknown>;
  notes: string | null;
  source: "ia" | "manual" | "cct" | "merged";
  extracted_at: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  created_at: string;
  updated_at: string;
};

export const ENCARGOS_DEFAULT: BidPricingEncargos = {
  fgts_pct: 8,
  inss_patronal_pct: 20,
  rat_pct: 3,
  terceiros_pct: 5.8,
  decimo_terceiro_pct: 8.33,
  ferias_pct: 8.33,
  terco_ferias_pct: 2.78,
  aviso_previo_pct: 1.39,
  outros_pct: 0,
  outros_descricao: "",
};

export function isLockedStatus(status: BidPricingStatus | null | undefined) {
  return status === "confirmed" || status === "edited";
}

export function numeroOuNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function textoOuNull(value: unknown, max = 200): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  if (!t) return null;
  return t.slice(0, max);
}

export function normalizarEncargos(raw: unknown): BidPricingEncargos {
  const base: BidPricingEncargos = { ...ENCARGOS_DEFAULT };
  if (!raw || typeof raw !== "object") return base;
  const obj = raw as Record<string, unknown>;
  const numericKeys = [
    "fgts_pct",
    "inss_patronal_pct",
    "rat_pct",
    "terceiros_pct",
    "decimo_terceiro_pct",
    "ferias_pct",
    "terco_ferias_pct",
    "aviso_previo_pct",
    "outros_pct",
  ] as const;
  for (const key of numericKeys) {
    const n = numeroOuNull(obj[key]);
    if (n != null) base[key] = n;
  }
  const desc = textoOuNull(obj.outros_descricao, 300);
  if (desc) base.outros_descricao = desc;

  if (obj.pacote && typeof obj.pacote === "object") {
    const p = obj.pacote as Record<string, unknown>;
    const nome = textoOuNull(p.nome, 120);
    const versao = textoOuNull(p.versao, 40);
    if (nome && versao) {
      base.pacote = {
        nome,
        versao,
        fonte: textoOuNull(p.fonte, 400) ?? undefined,
      };
    }
  }
  if (Array.isArray(obj.outros_itens)) {
    base.outros_itens = obj.outros_itens
      .map((row) => {
        if (!row || typeof row !== "object") return null;
        const r = row as Record<string, unknown>;
        const codigo = textoOuNull(r.codigo, 40);
        const nome = textoOuNull(r.nome, 120);
        const pct = numeroOuNull(r.pct);
        if (!codigo || !nome || pct == null) return null;
        return { codigo, nome, pct };
      })
      .filter(Boolean) as { codigo: string; nome: string; pct: number }[];
  }
  return base;
}

export function normalizarBeneficios(raw: unknown): BidPricingBeneficios {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  return {
    vt: numeroOuNull(obj.vt) ?? undefined,
    vr: numeroOuNull(obj.vr) ?? undefined,
    va: numeroOuNull(obj.va) ?? undefined,
    plano_saude: numeroOuNull(obj.plano_saude) ?? undefined,
    outros: textoOuNull(obj.outros, 300) ?? undefined,
  };
}

export function normalizarFuncoes(raw: unknown): BidPricingFuncao[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const obj = item as Record<string, unknown>;
      const nome = textoOuNull(obj.nome, 120);
      if (!nome) return null;
      return {
        nome,
        quantidade_postos: numeroOuNull(obj.quantidade_postos),
        escala: textoOuNull(obj.escala, 40),
        trecho: textoOuNull(obj.trecho, 200),
      } satisfies BidPricingFuncao;
    })
    .filter((x) => x !== null)
    .slice(0, 40);
}

export type ExtracaoPricingIA = {
  uf?: string | null;
  city?: string | null;
  categoria?: string | null;
  sindicato?: string | null;
  piso_mensal?: number | null;
  beneficios?: BidPricingBeneficios;
  encargos?: BidPricingEncargos;
  despesas_adm_pct?: number | null;
  impostos_pct?: number | null;
  lucro_pct?: number | null;
  funcoes?: BidPricingFuncao[];
  cct_sugerida?: string | null;
  evidence?: Record<string, unknown>;
  notes?: string | null;
};

export function montarPromptPricingParams(
  titulo: string,
  textoEdital: string,
  ccts: Array<{ id: string; name: string; uf: string | null; categoria: string | null }>
): string {
  const listaCct = ccts
    .slice(0, 40)
    .map(
      (c) =>
        `${c.id} | ${c.name} | UF=${c.uf ?? "-"} | cat=${c.categoria ?? "-"}`
    )
    .join("\n");

  return `Você analisa editais/BIDs brasileiros de serviços (vigilância, limpeza, portaria etc.).
Extraia APENAS parâmetros estruturados de localização, CCT/mão de obra e premissas comerciais quando constarem no documento.
Devolva SOMENTE um objeto JSON válido, sem markdown.

REGRAS:
1. Não invente valores. Se não constar no texto, use null.
2. Encargos (FGTS, INSS etc.) só preencha se o edital/planilha citar; senão deixe encargos como {}.
3. "funcoes" lista postos/funções mencionadas com quantidade e escala quando houver.
4. "cct_sugerida" deve ser o id de uma CCT da lista abaixo se houver match claro por UF/categoria/sindicato; senão null.
5. Em "evidence", inclua chaves curtas com trechos literais (máx. 180 chars) que sustentam uf, piso, benefícios etc.

FORMATO:
{
  "uf": "CE",
  "city": null,
  "categoria": "Vigilância",
  "sindicato": null,
  "piso_mensal": null,
  "beneficios": { "vt": null, "vr": null, "va": null, "plano_saude": null, "outros": null },
  "encargos": {},
  "despesas_adm_pct": null,
  "impostos_pct": null,
  "lucro_pct": null,
  "funcoes": [{ "nome": "", "quantidade_postos": null, "escala": null, "trecho": null }],
  "cct_sugerida": null,
  "evidence": {},
  "notes": null
}

CCTS DA EMPRESA (id | nome | uf | categoria):
${listaCct || "(nenhuma CCT cadastrada)"}

TÍTULO DO BID: ${titulo || "(sem título)"}

TEXTO DO EDITAL:
"""
${textoEdital.slice(0, 120_000)}
"""`;
}

export function parseExtracaoPricingIA(raw: string): ExtracaoPricingIA | null {
  const trimmed = raw.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return null;

  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    const uf = textoOuNull(parsed.uf, 2)?.toUpperCase() ?? null;
    return {
      uf,
      city: textoOuNull(parsed.city, 80),
      categoria: textoOuNull(parsed.categoria, 80),
      sindicato: textoOuNull(parsed.sindicato, 160),
      piso_mensal: numeroOuNull(parsed.piso_mensal),
      beneficios: normalizarBeneficios(parsed.beneficios),
      encargos: normalizarEncargos(
        parsed.encargos && typeof parsed.encargos === "object" &&
          Object.keys(parsed.encargos as object).length > 0
          ? parsed.encargos
          : ENCARGOS_DEFAULT
      ),
      despesas_adm_pct: numeroOuNull(parsed.despesas_adm_pct),
      impostos_pct: numeroOuNull(parsed.impostos_pct),
      lucro_pct: numeroOuNull(parsed.lucro_pct),
      funcoes: normalizarFuncoes(parsed.funcoes),
      cct_sugerida: textoOuNull(parsed.cct_sugerida, 80),
      evidence:
        parsed.evidence && typeof parsed.evidence === "object"
          ? (parsed.evidence as Record<string, unknown>)
          : {},
      notes: textoOuNull(parsed.notes, 500),
    };
  } catch {
    return null;
  }
}
