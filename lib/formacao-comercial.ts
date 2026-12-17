/**
 * Camada comercial Seguro sobre o custo da planilha aberta.
 *
 * Ordem: MO (custo) → formação POR DENTRO → + add-ons do bid
 * (reserva / equipamentos / escopo / linhas manuais).
 *
 * Add-ons NÃO usam default Unimed silencioso — vêm de
 * bid_pricing_params.addons_comerciais (preset explícito se desejado).
 */
import type { ItemUniversal } from "@/lib/dimensionamento";
import {
  arredondarMoeda,
  calcularFormacaoPreco,
  totaisItens,
} from "@/lib/dimensionamento";
import {
  ADDONS_PRESET_UNIMED,
  type AddonLinhaManual,
} from "@/lib/addons-comerciais";

/** Formação % por dentro (ainda com default Seguro; add-ons são separados). */
export const FORMACAO_SEGURO_DEFAULT = {
  despesas_adm_pct: 10,
  impostos_pct: 11.4,
  lucro_pct: 7,
  ...ADDONS_PRESET_UNIMED,
};

export function itemEhAddonComercial(item: ItemUniversal): boolean {
  if (item.origem === "planilha_aberta_comercial") return true;
  const nome = String(item.item || item.nome || "");
  return /reserva t[eé]cnica|equipamentos \(comercial\)|escopo extra/i.test(
    nome
  );
}

/** Base de custo para formação por dentro (exclui add-ons comerciais). */
export function itensBaseFormacao(itens: ItemUniversal[]): ItemUniversal[] {
  return itens.filter((i) => !itemEhAddonComercial(i));
}

export function totaisBaseFormacao(itens: ItemUniversal[]) {
  return totaisItens(itensBaseFormacao(itens));
}

export type CamadaComercialOpts = {
  despesas_adm_pct?: number | null;
  impostos_pct?: number | null;
  lucro_pct?: number | null;
  /** Já resolvido (mensal total). Sem default Unimed se omitido → 0. */
  reserva_tecnica_mensal?: number | null;
  equipamentos_mensal?: number | null;
  escopo_extra_mensal?: number | null;
  linhas_manuais?: AddonLinhaManual[];
  totalPostos?: number;
};

/**
 * Acrescenta linhas de reserva/equipamentos/escopo/manuais.
 * Não altera preços de MO; formação % aplica-se só na base.
 * Add-ons omitidos = 0 (não injeta Unimed).
 */
export function aplicarCamadaComercial(
  itens: ItemUniversal[],
  opts: CamadaComercialOpts = {}
): { itens: ItemUniversal[]; meta: Record<string, number> } {
  const out = itens.filter((i) => !itemEhAddonComercial(i));
  const totalPostos =
    opts.totalPostos && opts.totalPostos > 0
      ? opts.totalPostos
      : out
          .filter((i) => String(i.grupo || "").toUpperCase() === "MAO_DE_OBRA")
          .reduce((s, i) => s + (Number(i.quantidade) || 0), 0);

  const reservaTotal = Number(opts.reserva_tecnica_mensal) || 0;
  const equipamentos = Number(opts.equipamentos_mensal) || 0;
  const escopoExtra = Number(opts.escopo_extra_mensal) || 0;

  if (reservaTotal > 0) {
    out.push({
      id: "comercial-reserva-tecnica",
      item: "Reserva técnica e prepostos",
      nome: "Reserva técnica e prepostos",
      grupo: "CUSTO_INDIRETO",
      unidade: "mês",
      quantidade: 1,
      preco_unitario: reservaTotal,
      preco_unitario_estimado: reservaTotal,
      periodicidade: "MENSAL",
      origem: "planilha_aberta_comercial",
      requer_validacao: true,
      observacoes: `Add-on do bid (fora do por dentro). Postos na base=${totalPostos}.`,
    });
  }

  if (equipamentos > 0) {
    out.push({
      id: "comercial-equipamentos",
      item: "Equipamentos (comercial)",
      nome: "Equipamentos (comercial)",
      grupo: "EQUIPAMENTO",
      unidade: "mês",
      quantidade: 1,
      preco_unitario: equipamentos,
      preco_unitario_estimado: equipamentos,
      periodicidade: "MENSAL",
      origem: "planilha_aberta_comercial",
      requer_validacao: true,
      observacoes: "Add-on do bid — equipamentos/comercial.",
    });
  }

  if (escopoExtra > 0) {
    out.push({
      id: "comercial-escopo-extra",
      item: "Escopo extra (prepostos / TST / coordenação)",
      nome: "Escopo extra (prepostos / TST / coordenação)",
      grupo: "CUSTO_INDIRETO",
      unidade: "mês",
      quantidade: 1,
      preco_unitario: escopoExtra,
      preco_unitario_estimado: escopoExtra,
      periodicidade: "MENSAL",
      origem: "planilha_aberta_comercial",
      requer_validacao: true,
      observacoes: "Add-on do bid — escopo extra.",
    });
  }

  for (const linha of opts.linhas_manuais ?? []) {
    const valor = Number(linha.valor_mensal) || 0;
    if (!(valor > 0) || !linha.nome?.trim()) continue;
    out.push({
      id: `comercial-manual-${linha.id || linha.nome.slice(0, 24)}`,
      item: linha.nome.trim(),
      nome: linha.nome.trim(),
      grupo: "CUSTO_INDIRETO",
      unidade: "mês",
      quantidade: 1,
      preco_unitario: valor,
      preco_unitario_estimado: valor,
      periodicidade: "MENSAL",
      origem: "planilha_aberta_comercial",
      requer_validacao: true,
      observacoes: "Add-on manual do bid.",
    });
  }

  const base = totaisItens(itensBaseFormacao(out));
  const formacao = calcularFormacaoPreco(
    base.mensal,
    Number(opts.despesas_adm_pct ?? FORMACAO_SEGURO_DEFAULT.despesas_adm_pct),
    Number(opts.impostos_pct ?? FORMACAO_SEGURO_DEFAULT.impostos_pct),
    Number(opts.lucro_pct ?? FORMACAO_SEGURO_DEFAULT.lucro_pct)
  );
  const addons = totaisItens(out.filter(itemEhAddonComercial));
  const precoComercial = arredondarMoeda(
    formacao.preco_final_mensal + addons.mensal
  );

  return {
    itens: out,
    meta: {
      custo_base: formacao.custo_total_mensal,
      preco_por_dentro: formacao.preco_final_mensal,
      addons: addons.mensal,
      preco_comercial_mensal: precoComercial,
      total_postos: totalPostos,
    },
  };
}

export function calcularPrecoComercialMensal(
  itens: ItemUniversal[],
  opts: CamadaComercialOpts = {}
) {
  const base = totaisBaseFormacao(itens);
  const formacao = calcularFormacaoPreco(
    base.mensal,
    Number(opts.despesas_adm_pct ?? FORMACAO_SEGURO_DEFAULT.despesas_adm_pct),
    Number(opts.impostos_pct ?? FORMACAO_SEGURO_DEFAULT.impostos_pct),
    Number(opts.lucro_pct ?? FORMACAO_SEGURO_DEFAULT.lucro_pct)
  );
  const addons = totaisItens(itens.filter(itemEhAddonComercial));
  return {
    ...formacao,
    addons_mensal: addons.mensal,
    preco_comercial_mensal: arredondarMoeda(
      formacao.preco_final_mensal + addons.mensal
    ),
  };
}
