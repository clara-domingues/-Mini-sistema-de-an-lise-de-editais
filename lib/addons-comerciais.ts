/**
 * Add-ons comerciais do bid (camada sobre a MO).
 * Valores vêm de bid_pricing_params.addons_comerciais — sem default Unimed silencioso.
 */
import { numeroOuNull, textoOuNull } from "@/lib/bid-pricing-params";
import { arredondarMoeda } from "@/lib/dimensionamento";

export type AddonLinhaManual = {
  id?: string;
  nome: string;
  valor_mensal: number;
};

export type AddonsComerciais = {
  /** Total mensal fixo (preferido quando preenchido). */
  reserva_tecnica_mensal?: number | null;
  /** Alternativa: R$ por posto × totalPostos. */
  reserva_tecnica_por_posto?: number | null;
  equipamentos_mensal?: number | null;
  equipamentos_por_posto?: number | null;
  escopo_extra_mensal?: number | null;
  escopo_extra_por_posto?: number | null;
  /** Linhas extras explícitas (não misturam com MO). */
  linhas_manuais?: AddonLinhaManual[];
};

/** Preset explícito Unimed — só aplicar quando o usuário/seed pedir. */
export const ADDONS_PRESET_UNIMED: AddonsComerciais = {
  reserva_tecnica_mensal: 194174.8,
  equipamentos_mensal: 26968.61,
  escopo_extra_mensal: 32198.73,
  linhas_manuais: [],
};

function resolveValor(
  mensal: number | null | undefined,
  porPosto: number | null | undefined,
  totalPostos: number
): number {
  if (mensal != null && Number.isFinite(mensal) && mensal > 0) {
    return arredondarMoeda(mensal);
  }
  if (
    porPosto != null &&
    Number.isFinite(porPosto) &&
    porPosto > 0 &&
    totalPostos > 0
  ) {
    return arredondarMoeda(porPosto * totalPostos);
  }
  return 0;
}

export function normalizarAddonsComerciais(raw: unknown): AddonsComerciais {
  if (!raw || typeof raw !== "object") return {};
  const o = raw as Record<string, unknown>;
  const linhasRaw = Array.isArray(o.linhas_manuais) ? o.linhas_manuais : [];
  const linhas_manuais = linhasRaw
    .map((row, idx) => {
      if (!row || typeof row !== "object") return null;
      const r = row as Record<string, unknown>;
      const nome = textoOuNull(r.nome, 160);
      const valor = numeroOuNull(r.valor_mensal);
      if (!nome || valor == null || valor <= 0) return null;
      return {
        id: textoOuNull(r.id, 40) ?? `manual-${idx + 1}`,
        nome,
        valor_mensal: valor,
      };
    })
    .filter(Boolean) as AddonLinhaManual[];

  return {
    reserva_tecnica_mensal: numeroOuNull(o.reserva_tecnica_mensal),
    reserva_tecnica_por_posto: numeroOuNull(o.reserva_tecnica_por_posto),
    equipamentos_mensal: numeroOuNull(o.equipamentos_mensal),
    equipamentos_por_posto: numeroOuNull(o.equipamentos_por_posto),
    escopo_extra_mensal: numeroOuNull(o.escopo_extra_mensal),
    escopo_extra_por_posto: numeroOuNull(o.escopo_extra_por_posto),
    linhas_manuais,
  };
}

export function totalAddonsResolvido(
  addons: AddonsComerciais,
  totalPostos = 0
): number {
  const opts = camadaOptsFromAddons(addons, { totalPostos });
  const base =
    (opts.reserva_tecnica_mensal ?? 0) +
    (opts.equipamentos_mensal ?? 0) +
    (opts.escopo_extra_mensal ?? 0);
  const manuais = (addons.linhas_manuais ?? []).reduce(
    (s, l) => s + (Number(l.valor_mensal) || 0),
    0
  );
  return arredondarMoeda(base + manuais);
}

/**
 * Converte add-ons do bid + formação % em opts da camada comercial.
 * Sem fallback Unimed nos valores de reserva/equip/escopo.
 */
export function camadaOptsFromAddons(
  addons: AddonsComerciais | null | undefined,
  formacao: {
    despesas_adm_pct?: number | null;
    impostos_pct?: number | null;
    lucro_pct?: number | null;
    totalPostos?: number;
  } = {}
): {
  despesas_adm_pct: number | null;
  impostos_pct: number | null;
  lucro_pct: number | null;
  totalPostos: number;
  reserva_tecnica_mensal: number;
  equipamentos_mensal: number;
  escopo_extra_mensal: number;
  linhas_manuais: AddonLinhaManual[];
} {
  const a = addons ?? {};
  const postos = formacao.totalPostos ?? 0;
  return {
    despesas_adm_pct: formacao.despesas_adm_pct ?? null,
    impostos_pct: formacao.impostos_pct ?? null,
    lucro_pct: formacao.lucro_pct ?? null,
    totalPostos: postos,
    reserva_tecnica_mensal: resolveValor(
      a.reserva_tecnica_mensal,
      a.reserva_tecnica_por_posto,
      postos
    ),
    equipamentos_mensal: resolveValor(
      a.equipamentos_mensal,
      a.equipamentos_por_posto,
      postos
    ),
    escopo_extra_mensal: resolveValor(
      a.escopo_extra_mensal,
      a.escopo_extra_por_posto,
      postos
    ),
    linhas_manuais: a.linhas_manuais ?? [],
  };
}
