import type { SupabaseClient } from "@supabase/supabase-js";
import {
  arredondarMoeda,
  type ItemUniversal,
} from "@/lib/dimensionamento";
import {
  ENCARGOS_DEFAULT,
  normalizarBeneficios,
  normalizarEncargos,
  normalizarFuncoes,
  numeroOuNull,
  type BidPricingBeneficios,
  type BidPricingEncargos,
  type BidPricingFuncao,
  type BidPricingParams,
} from "@/lib/bid-pricing-params";
import type { ParametrosExport } from "@/lib/exportDimensionamento";

export type InsumosBid = {
  params: BidPricingParams | null;
  cctNome: string | null;
  roles: Array<{
    id: string;
    nome: string;
    escala: string | null;
    insalubridade_pct: number;
    periculosidade_pct: number;
    items: Array<{
      item_id: string;
      quantidade_padrao: number;
      preco_override: number | null;
      depreciacao_override: number | null;
      name: string;
      unit_price: number | null;
      estimated_price: number | null;
      type: string | null;
    }>;
  }>;
};

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();

function chaveItem(item: ItemUniversal) {
  return [
    String(item.grupo ?? ""),
    String(item.funcao ?? ""),
    norm(String(item.item ?? item.nome ?? "")),
  ].join("|");
}

function tipoParaGrupo(tipo: string | null): ItemUniversal["grupo"] {
  const t = norm(tipo ?? "");
  if (t.includes("EPI")) return "EPI";
  if (t.includes("EXAME")) return "EXAME";
  if (t.includes("TREIN")) return "TREINAMENTO";
  if (t.includes("UNIFORM")) return "UNIFORME";
  if (t.includes("SERV")) return "SERVICO";
  return "MATERIAL";
}

function matchRole(
  funcaoNome: string,
  roles: InsumosBid["roles"]
) {
  const alvo = norm(funcaoNome);
  if (!alvo) return null;
  const exact = roles.find((r) => norm(r.nome) === alvo);
  if (exact) return exact;
  return (
    roles.find(
      (r) =>
        norm(r.nome).includes(alvo) || alvo.includes(norm(r.nome))
    ) ?? null
  );
}

export async function carregarInsumosBid(
  supabase: SupabaseClient,
  tenantId: string,
  bidId: string
): Promise<InsumosBid> {
  const { data: params } = await supabase
    .from("bid_pricing_params")
    .select("*, collective_agreements(id, name)")
    .eq("bid_id", bidId)
    .eq("tenant_id", tenantId)
    .maybeSingle();

  const { data: rolesRaw } = await supabase
    .from("job_roles")
    .select(
      "id,nome,escala,insalubridade_pct,periculosidade_pct,job_role_items(item_id,quantidade_padrao,preco_override,depreciacao_override,catalog_items(id,name,unit_price,estimated_price,type))"
    )
    .eq("tenant_id", tenantId)
    .eq("active", true);

  const roles = (rolesRaw ?? []).map((role) => {
    const r = role as Record<string, unknown>;
    const kit = Array.isArray(r.job_role_items) ? r.job_role_items : [];
    return {
      id: String(r.id),
      nome: String(r.nome ?? ""),
      escala: (r.escala as string | null) ?? null,
      insalubridade_pct: Number(r.insalubridade_pct ?? 0),
      periculosidade_pct: Number(r.periculosidade_pct ?? 0),
      items: kit.map((line) => {
        const l = line as Record<string, unknown>;
        const cat = (l.catalog_items ?? {}) as Record<string, unknown>;
        return {
          item_id: String(l.item_id),
          quantidade_padrao: Number(l.quantidade_padrao ?? 1),
          preco_override:
            l.preco_override == null ? null : Number(l.preco_override),
          depreciacao_override:
            l.depreciacao_override == null
              ? null
              : Number(l.depreciacao_override),
          name: String(cat.name ?? "Item do kit"),
          unit_price:
            cat.unit_price == null ? null : Number(cat.unit_price),
          estimated_price:
            cat.estimated_price == null
              ? null
              : Number(cat.estimated_price),
          type: (cat.type as string | null) ?? null,
        };
      }),
    };
  });

  const cctJoin = params?.collective_agreements as
    | { name?: string }
    | null
    | undefined;

  return {
    params: (params as BidPricingParams | null) ?? null,
    cctNome: cctJoin?.name ?? null,
    roles,
  };
}

export function parametrosExportFromInsumos(
  insumos: InsumosBid
): ParametrosExport {
  const p = insumos.params;
  if (!p) return {};
  return {
    uf: p.uf,
    convencao: insumos.cctNome ?? p.sindicato ?? p.categoria,
    despesas_pct: p.despesas_adm_pct,
    impostos_pct: p.impostos_pct,
    lucro_pct: p.lucro_pct,
  };
}

/** Soma % de encargos (FGTS+INSS+…) para provisão sobre o piso. */
export function somaEncargosPct(encargos: BidPricingEncargos): number {
  const e = normalizarEncargos(encargos);
  return (
    (e.fgts_pct ?? 0) +
    (e.inss_patronal_pct ?? 0) +
    (e.rat_pct ?? 0) +
    (e.terceiros_pct ?? 0) +
    (e.decimo_terceiro_pct ?? 0) +
    (e.ferias_pct ?? 0) +
    (e.terco_ferias_pct ?? 0) +
    (e.aviso_previo_pct ?? 0) +
    (e.outros_pct ?? 0)
  );
}

/**
 * Injeta mão de obra, encargos, benefícios e kits de cargos
 * a partir dos parâmetros do bid + cadastros do tenant.
 * Não remove itens já existentes do edital; só completa faltantes.
 */
export function enriquecerItensComInsumos(
  itensBase: ItemUniversal[],
  insumos: InsumosBid
): { itens: ItemUniversal[]; aplicados: string[] } {
  const itens = [...itensBase];
  const existentes = new Set(itens.map(chaveItem));
  const aplicados: string[] = [];
  const params = insumos.params;
  if (!params) return { itens, aplicados };

  const funcoes: BidPricingFuncao[] =
    params.funcoes?.length
      ? normalizarFuncoes(params.funcoes)
      : [];
  const piso = numeroOuNull(params.piso_mensal);
  const beneficios = normalizarBeneficios(params.beneficios) as BidPricingBeneficios;
  const encargos = normalizarEncargos(params.encargos ?? ENCARGOS_DEFAULT);
  const encargosPct = somaEncargosPct(encargos);

  const funcoesEfetivas =
    funcoes.length > 0
      ? funcoes
      : [{ nome: params.categoria || "Posto", quantidade_postos: 1, escala: null }];

  for (const funcao of funcoesEfetivas) {
    const postos = Math.max(1, Number(funcao.quantidade_postos ?? 1) || 1);
    const role = matchRole(funcao.nome, insumos.roles);

    if (piso != null && piso > 0) {
      const mo: ItemUniversal = {
        id: `insumo-mo-${norm(funcao.nome)}`,
        item: `Salário base — ${funcao.nome}`,
        grupo: "MAO_DE_OBRA",
        funcao: funcao.nome,
        unidade: "POSTO",
        quantidade: postos,
        preco_unitario_estimado: piso,
        periodicidade: "MENSAL",
        origem: "calculado",
        requer_validacao: params.status !== "confirmed",
        observacoes: [
          params.uf ? `UF ${params.uf}` : null,
          role?.escala || funcao.escala
            ? `Escala ${role?.escala || funcao.escala}`
            : null,
          insumos.cctNome ? `CCT ${insumos.cctNome}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      };
      const k = chaveItem(mo);
      if (!existentes.has(k)) {
        itens.push(mo);
        existentes.add(k);
        aplicados.push(`mão de obra (${funcao.nome})`);
      }

      if (encargosPct > 0) {
        const valorEncargo = arredondarMoeda((piso * encargosPct) / 100);
        const enc: ItemUniversal = {
          id: `insumo-enc-${norm(funcao.nome)}`,
          item: `Encargos sociais (${encargosPct.toFixed(2).replace(".", ",")}%) — ${funcao.nome}`,
          grupo: "ENCARGO",
          funcao: funcao.nome,
          unidade: "POSTO",
          quantidade: postos,
          preco_unitario_estimado: valorEncargo,
          periodicidade: "MENSAL",
          origem: "calculado",
          requer_validacao: params.status !== "confirmed",
          observacoes: "Composição a partir dos encargos da CCT/bid",
        };
        const ke = chaveItem(enc);
        if (!existentes.has(ke)) {
          itens.push(enc);
          existentes.add(ke);
          aplicados.push(`encargos (${funcao.nome})`);
        }
      }

      const addBen = (label: string, valor?: number) => {
        if (valor == null || !(valor > 0)) return;
        const ben: ItemUniversal = {
          id: `insumo-ben-${norm(label)}-${norm(funcao.nome)}`,
          item: `${label} — ${funcao.nome}`,
          grupo: "BENEFICIO",
          funcao: funcao.nome,
          unidade: "POSTO",
          quantidade: postos,
          preco_unitario_estimado: valor,
          periodicidade: "MENSAL",
          origem: "calculado",
          requer_validacao: params.status !== "confirmed",
        };
        const kb = chaveItem(ben);
        if (!existentes.has(kb)) {
          itens.push(ben);
          existentes.add(kb);
          aplicados.push(`${label} (${funcao.nome})`);
        }
      };
      addBen("Vale-transporte", beneficios.vt);
      addBen("Vale-refeição", beneficios.vr);
      addBen("Vale-alimentação", beneficios.va);
      addBen("Plano de saúde", beneficios.plano_saude);
    }

    if (role) {
      for (const kit of role.items) {
        const preco =
          kit.preco_override ??
          kit.estimated_price ??
          kit.unit_price;
        const qtd = arredondarMoeda(kit.quantidade_padrao * postos);
        const dep = kit.depreciacao_override;
        const linha: ItemUniversal = {
          id: `insumo-kit-${role.id}-${kit.item_id}`,
          catalog_item_id: kit.item_id,
          item: kit.name,
          grupo: tipoParaGrupo(kit.type),
          funcao: funcao.nome,
          unidade: "UN",
          quantidade: qtd,
          preco_unitario_estimado: preco != null && preco > 0 ? preco : null,
          periodicidade: dep != null && dep > 0 ? "DEPRECIACAO" : "MENSAL",
          depreciacao_meses: dep != null && dep > 0 ? dep : null,
          origem: "catalogo",
          role_id: role.id,
          requer_validacao: params.status !== "confirmed",
          observacoes: `Kit do cargo ${role.nome}`,
        };
        const kk = chaveItem(linha);
        if (!existentes.has(kk)) {
          itens.push(linha);
          existentes.add(kk);
          aplicados.push(`kit ${kit.name}`);
        }
      }

      // Adicionais do cargo sobre o piso
      if (piso != null && piso > 0) {
        if (role.insalubridade_pct > 0) {
          const add: ItemUniversal = {
            id: `insumo-insal-${role.id}`,
            item: `Insalubridade (${role.insalubridade_pct}%) — ${funcao.nome}`,
            grupo: "MAO_DE_OBRA",
            funcao: funcao.nome,
            unidade: "POSTO",
            quantidade: postos,
            preco_unitario_estimado: arredondarMoeda(
              (piso * role.insalubridade_pct) / 100
            ),
            periodicidade: "MENSAL",
            origem: "calculado",
            role_id: role.id,
            requer_validacao: params.status !== "confirmed",
          };
          const ki = chaveItem(add);
          if (!existentes.has(ki)) {
            itens.push(add);
            existentes.add(ki);
            aplicados.push(`insalubridade (${funcao.nome})`);
          }
        }
        if (role.periculosidade_pct > 0) {
          const add: ItemUniversal = {
            id: `insumo-peric-${role.id}`,
            item: `Periculosidade (${role.periculosidade_pct}%) — ${funcao.nome}`,
            grupo: "MAO_DE_OBRA",
            funcao: funcao.nome,
            unidade: "POSTO",
            quantidade: postos,
            preco_unitario_estimado: arredondarMoeda(
              (piso * role.periculosidade_pct) / 100
            ),
            periodicidade: "MENSAL",
            origem: "calculado",
            role_id: role.id,
            requer_validacao: params.status !== "confirmed",
          };
          const kp = chaveItem(add);
          if (!existentes.has(kp)) {
            itens.push(add);
            existentes.add(kp);
            aplicados.push(`periculosidade (${funcao.nome})`);
          }
        }
      }
    }
  }

  return { itens, aplicados: Array.from(new Set(aplicados)) };
}
