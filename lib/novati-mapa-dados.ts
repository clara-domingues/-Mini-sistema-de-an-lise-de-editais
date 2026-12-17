/**
 * Mapa de origem dos dados BidMaster × Novati.
 * Lista curada para alinhar com o time Novati (integração futura).
 * Editar aqui quando o time confirmar o que já existe no ERP.
 */

export type StatusOrigem =
  | "Manual hoje"
  | "API Novati (futuro)"
  | "Cliente"
  | "Público/BidMaster"
  | "Gerado no BidMaster"
  | "Export V1 hoje";

export type ItemMapaNovati = {
  id: string;
  nome: string;
  oQueE: string;
  origemAtual: string;
  destinoFuturo: string;
  status: StatusOrigem;
  nota?: string;
};

export type BlocoMapaNovati = {
  id: string;
  titulo: string;
  descricao: string;
  itens: ItemMapaNovati[];
};

export type CampoDetalheNovati = {
  campo: string;
  descricao: string;
  obrigatorio: boolean;
  exemplo?: string;
};

export type CategoriaDetalheNovati = {
  id: string;
  titulo: string;
  resumo: string;
  campos: CampoDetalheNovati[];
};

/** 1. Dados mestres a buscar no Novati via API no futuro */
export const BLOCO_BUSCAR_NOVATI: BlocoMapaNovati = {
  id: "buscar-novati",
  titulo: "Buscar no Novati (integração futura)",
  descricao:
    "Cadastros que a operação já mantém no Novati. Hoje o BidMaster replica à mão; no futuro conectamos pela API.",
  itens: [
    {
      id: "catalogo",
      nome: "Catálogo (itens)",
      oQueE:
        "Itens e preços da empresa (EPI, exames, materiais, serviços) usados na composição de custo.",
      origemAtual: "Cadastro manual no BidMaster (/catalogo)",
      destinoFuturo: "Sincronizar / consultar API Novati",
      status: "API Novati (futuro)",
      nota: "Prioridade: já existe no Novati — evidenciar para o time.",
    },
    {
      id: "cargos-kits",
      nome: "Postos / cargos & kits",
      oQueE:
        "Funções (vigilante, porteiro…) e o kit padrão de itens de cada cargo.",
      origemAtual: "Cadastro manual no BidMaster (/cargos)",
      destinoFuturo: "Confirmar se já vive no Novati; se sim, API",
      status: "API Novati (futuro)",
      nota: "Confirmar com Novati se cargos/kits já estão modelados no ERP.",
    },
    {
      id: "params-comerciais",
      nome: "Parâmetros comerciais da empresa",
      oQueE:
        "Despesa administrativa %, impostos %, lucro % e afins usados na formação de preço.",
      origemAtual: "Parâmetros manuais / perfil da empresa no BidMaster",
      destinoFuturo: "Só via API se a operação confirmar que vive no Novati",
      status: "Manual hoje",
      nota: "Pendente confirmação do time — não assumir sem validação.",
    },
  ],
};

/** 2. O que NÃO depende do Novati */
export const BLOCO_NAO_NOVATI: BlocoMapaNovati = {
  id: "nao-novati",
  titulo: "Não vem do Novati",
  descricao:
    "Fontes externas ou geradas no BidMaster. Não pedir ao time Novati.",
  itens: [
    {
      id: "edital-rfp",
      nome: "Edital / RFP",
      oQueE:
        "Documento do cliente com escopo, exigências, prazos e condições do serviço.",
      origemAtual: "Upload do pacote da oportunidade (cliente)",
      destinoFuturo: "Continua vindo do cliente",
      status: "Cliente",
    },
    {
      id: "rfi",
      nome: "RFI",
      oQueE:
        "Planilha ou pedido de informações do cliente (postos, locais, escalas).",
      origemAtual: "Anexo do cliente na oportunidade",
      destinoFuturo: "Continua vindo do cliente",
      status: "Cliente",
    },
    {
      id: "cct",
      nome: "CCT",
      oQueE:
        "Convenção coletiva: pisos, benefícios e regras da mão de obra.",
      origemAtual: "Fonte pública + cadastro BidMaster (/cct)",
      destinoFuturo: "Mantém público / BidMaster — sem API Novati",
      status: "Público/BidMaster",
    },
    {
      id: "volumetria",
      nome: "Volumetria confirmada",
      oQueE:
        "Postos, locais e turnos organizados e confirmados antes da planilha aberta.",
      origemAtual: "Gerada/organizada no BidMaster a partir do pacote do cliente",
      destinoFuturo: "Continua etapa interna do BidMaster",
      status: "Gerado no BidMaster",
    },
  ],
};

/** 3. Sentido inverso: BidMaster → Novati (já existe V1) */
export const BLOCO_ENVIAR_NOVATI: BlocoMapaNovati = {
  id: "enviar-novati",
  titulo: "BidMaster envia ao Novati (já existe em V1)",
  descricao:
    "Não confundir com puxar cadastro: aqui o BidMaster exporta a carga de precificação do bid.",
  itens: [
    {
      id: "export-carga",
      nome: "Carga de precificação (export)",
      oQueE:
        "Arquivo XLSX/CSV com parâmetros, postos e itens do dimensionamento para precificar no Novati.",
      origemAtual: "Botão Exportar Novati na planilha de dimensionamento",
      destinoFuturo: "Alinhar layout oficial quando a Seguro enviar o template",
      status: "Export V1 hoje",
      nota: "Layout interno bidmaster-novati-v1 — ajustável em lib/exportNovati.ts.",
    },
  ],
};

export const BLOCOS_MAPA_NOVATI: BlocoMapaNovati[] = [
  BLOCO_BUSCAR_NOVATI,
  BLOCO_NAO_NOVATI,
  BLOCO_ENVIAR_NOVATI,
];

/**
 * Campos detalhados que o BidMaster precisa receber do Novati (API futura),
 * agrupados por categoria operacional.
 */
export const CATEGORIAS_DETALHE_NOVATI: CategoriaDetalheNovati[] = [
  {
    id: "itens",
    titulo: "Itens (catálogo)",
    resumo:
      "Cadastro mestre de produtos e serviços com preço — base da composição de custo e dos kits.",
    campos: [
      {
        campo: "codigo_item / id",
        descricao: "Identificador estável no Novati para sincronizar e evitar duplicata.",
        obrigatorio: true,
        exemplo: "NOV-EPI-0012",
      },
      {
        campo: "nome",
        descricao: "Nome comercial do item.",
        obrigatorio: true,
        exemplo: "Botina de segurança",
      },
      {
        campo: "tipo",
        descricao: "Produto ou serviço (e, se houver, subtipo: EPI, exame, treinamento…).",
        obrigatorio: true,
        exemplo: "produto / EPI",
      },
      {
        campo: "unidade",
        descricao: "Unidade de medida.",
        obrigatorio: true,
        exemplo: "UN, PAR, CX",
      },
      {
        campo: "preco_unitario",
        descricao: "Preço vigente usado na composição.",
        obrigatorio: true,
        exemplo: "89.90",
      },
      {
        campo: "moeda",
        descricao: "Moeda do preço (se o Novati operar multi-moeda).",
        obrigatorio: false,
        exemplo: "BRL",
      },
      {
        campo: "vigencia_preco / atualizado_em",
        descricao: "Data do preço para saber se está desatualizado.",
        obrigatorio: false,
        exemplo: "2026-01-15",
      },
      {
        campo: "vida_util_meses / depreciacao",
        descricao: "Meses de vida útil para rateio mensal (EPI, uniformes).",
        obrigatorio: false,
        exemplo: "12",
      },
      {
        campo: "ativo",
        descricao: "Se o item pode ser usado em novas composições.",
        obrigatorio: true,
        exemplo: "true",
      },
      {
        campo: "descricao",
        descricao: "Texto complementar / especificação.",
        obrigatorio: false,
      },
    ],
  },
  {
    id: "postos",
    titulo: "Postos / cargos",
    resumo:
      "Funções que viram postos no dimensionamento (escala, adicionais, vínculo com CCT quando houver).",
    campos: [
      {
        campo: "codigo_cargo / id",
        descricao: "Identificador estável do cargo no Novati.",
        obrigatorio: true,
        exemplo: "NOV-CARGO-VIG-12",
      },
      {
        campo: "nome_funcao",
        descricao: "Nome da função / cargo.",
        obrigatorio: true,
        exemplo: "Vigilante 12x36",
      },
      {
        campo: "escala",
        descricao: "Escala de trabalho padrão do cargo.",
        obrigatorio: true,
        exemplo: "12x36",
      },
      {
        campo: "insalubridade_pct",
        descricao: "Adicional de insalubridade (%), se aplicável ao cargo.",
        obrigatorio: false,
        exemplo: "20",
      },
      {
        campo: "periculosidade_pct",
        descricao: "Adicional de periculosidade (%), se aplicável.",
        obrigatorio: false,
        exemplo: "30",
      },
      {
        campo: "piso_referencia",
        descricao:
          "Piso salarial de referência no ERP (CCT em si continua pública/BidMaster).",
        obrigatorio: false,
        exemplo: "1820.00",
      },
      {
        campo: "uf / regiao",
        descricao: "Abrangência geográfica do cargo, se o Novati segmentar assim.",
        obrigatorio: false,
        exemplo: "CE",
      },
      {
        campo: "ativo",
        descricao: "Se o cargo pode ser usado em novas oportunidades.",
        obrigatorio: true,
        exemplo: "true",
      },
    ],
  },
  {
    id: "kits",
    titulo: "Kits (itens por cargo)",
    resumo:
      "Vínculo cargo → itens do catálogo com quantidade padrão — o que cada posto “leva”.",
    campos: [
      {
        campo: "codigo_cargo",
        descricao: "Referência ao cargo/posto no Novati.",
        obrigatorio: true,
      },
      {
        campo: "codigo_item",
        descricao: "Referência ao item do catálogo no Novati.",
        obrigatorio: true,
      },
      {
        campo: "quantidade_padrao",
        descricao: "Quantidade típica do item por posto/cargo.",
        obrigatorio: true,
        exemplo: "2",
      },
      {
        campo: "preco_override",
        descricao: "Preço específico neste kit, se diferente do catálogo.",
        obrigatorio: false,
      },
      {
        campo: "depreciacao_override",
        descricao: "Vida útil específica neste kit, se diferente do item.",
        obrigatorio: false,
        exemplo: "6",
      },
      {
        campo: "obrigatorio_no_kit",
        descricao: "Se o item sempre entra quando o cargo é escolhido.",
        obrigatorio: false,
        exemplo: "true",
      },
    ],
  },
  {
    id: "parametros",
    titulo: "Parâmetros comerciais (a confirmar)",
    resumo:
      "Só integrar se o time confirmar que esses percentuais já vivem no Novati.",
    campos: [
      {
        campo: "despesa_adm_pct",
        descricao: "Percentual de despesa administrativa.",
        obrigatorio: false,
        exemplo: "8",
      },
      {
        campo: "impostos_pct",
        descricao: "Percentual de impostos na formação.",
        obrigatorio: false,
        exemplo: "14.25",
      },
      {
        campo: "lucro_pct",
        descricao: "Percentual de lucro / markup.",
        obrigatorio: false,
        exemplo: "10",
      },
      {
        campo: "encargos_pacote_pct",
        descricao:
          "Se o Novati guarda pacote de encargos da empresa (além da CCT pública).",
        obrigatorio: false,
      },
      {
        campo: "vigencia",
        descricao: "Período de validade desses parâmetros.",
        obrigatorio: false,
      },
    ],
  },
];

/** Texto plano para copiar e encaminhar. */
export function montarResumoTextoNovati(
  blocos: BlocoMapaNovati[] = BLOCOS_MAPA_NOVATI,
  categorias: CategoriaDetalheNovati[] = CATEGORIAS_DETALHE_NOVATI
): string {
  const linhas: string[] = [
    "BidMaster × Novati — mapa de dados",
    "Para alinhar com o time Novati: o que buscar via API no futuro e o que NÃO depende deles.",
    "",
  ];

  for (const bloco of blocos) {
    linhas.push(`## ${bloco.titulo}`);
    linhas.push(bloco.descricao);
    linhas.push("");
    for (const item of bloco.itens) {
      linhas.push(`- ${item.nome} [${item.status}]`);
      linhas.push(`  O que é: ${item.oQueE}`);
      linhas.push(`  Origem atual: ${item.origemAtual}`);
      linhas.push(`  Destino futuro: ${item.destinoFuturo}`);
      if (item.nota) linhas.push(`  Nota: ${item.nota}`);
      linhas.push("");
    }
  }

  linhas.push("## Detalhamento dos campos a buscar no Novati");
  linhas.push(
    "Lista por categoria do que o BidMaster precisa receber na integração futura."
  );
  linhas.push("");

  for (const cat of categorias) {
    linhas.push(`### ${cat.titulo}`);
    linhas.push(cat.resumo);
    linhas.push("");
    for (const c of cat.campos) {
      const flag = c.obrigatorio ? "obrigatório" : "opcional";
      const ex = c.exemplo ? ` | ex.: ${c.exemplo}` : "";
      linhas.push(`- ${c.campo} (${flag}): ${c.descricao}${ex}`);
    }
    linhas.push("");
  }

  return linhas.join("\n").trim() + "\n";
}
