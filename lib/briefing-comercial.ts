/**
 * Briefing comercial da 1ª análise — leitura elaborada dos docs do bid
 * (dúvidas, riscos, oportunidades), além da volumetria operacional.
 */

export type BriefingComercial = {
  objeto: string;
  contexto_cliente: string;
  escopo_servicos: string[];
  volumetria_sintese: string[];
  duvidas: string[];
  riscos: string[];
  oportunidades: string[];
  pontos_atencao: string[];
  proximos_passos: string[];
};

const VAZIO: BriefingComercial = {
  objeto: "",
  contexto_cliente: "",
  escopo_servicos: [],
  volumetria_sintese: [],
  duvidas: [],
  riscos: [],
  oportunidades: [],
  pontos_atencao: [],
  proximos_passos: [],
};

function asStringList(valor: unknown, max = 20, maxLen = 400): string[] {
  if (!Array.isArray(valor)) return [];
  const out: string[] = [];
  for (const item of valor) {
    if (typeof item !== "string") continue;
    const t = item.trim().slice(0, maxLen);
    if (t) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

function asText(valor: unknown, max = 2000): string {
  if (typeof valor !== "string") return "";
  return valor.trim().slice(0, max);
}

export function normalizarBriefingComercial(
  bruto: unknown
): BriefingComercial | null {
  if (!bruto || typeof bruto !== "object") return null;
  const o = bruto as Record<string, unknown>;
  const objeto = asText(o.objeto, 2500);
  if (!objeto && !asStringList(o.duvidas).length && !asStringList(o.riscos).length) {
    return null;
  }
  return {
    objeto,
    contexto_cliente: asText(o.contexto_cliente, 1200),
    escopo_servicos: asStringList(o.escopo_servicos, 25),
    volumetria_sintese: asStringList(o.volumetria_sintese, 25),
    duvidas: asStringList(o.duvidas, 20),
    riscos: asStringList(o.riscos, 20),
    oportunidades: asStringList(o.oportunidades, 20),
    pontos_atencao: asStringList(o.pontos_atencao, 20),
    proximos_passos: asStringList(o.proximos_passos, 12),
  };
}

export function extrairBriefingSalvo(itensColuna: unknown): BriefingComercial | null {
  if (!itensColuna || typeof itensColuna !== "object" || Array.isArray(itensColuna)) {
    return null;
  }
  return normalizarBriefingComercial(
    (itensColuna as { briefing_comercial?: unknown }).briefing_comercial
  );
}

/** Fallback quando a 2ª chamada de IA falha. */
export function briefingFallback(opts: {
  objetoIA?: string;
  titulo?: string;
  cliente?: string;
  qtdItens: number;
  funcoes: string[];
  lacunas: string[];
  alertas: string[];
  semItens: boolean;
}): BriefingComercial {
  const funcoesUnicas = [...new Set(opts.funcoes.filter(Boolean))].slice(0, 15);
  const objeto =
    opts.objetoIA?.trim() ||
    (opts.semItens
      ? `Não foi possível identificar com clareza o escopo operacional em "${opts.titulo || "esta oportunidade"}". Revise o pacote documental.`
      : `Oportunidade "${opts.titulo || "sem título"}"${opts.cliente ? ` — ${opts.cliente}` : ""}: a análise identificou ${opts.qtdItens} itens/postos nos documentos. Validar volumetria, CCT e formação comercial antes da proposta.`);

  return {
    ...VAZIO,
    objeto,
    contexto_cliente: opts.cliente
      ? `Cliente: ${opts.cliente}. Título: ${opts.titulo || "—"}.`
      : opts.titulo
        ? `Título: ${opts.titulo}.`
        : "",
    escopo_servicos: opts.semItens
      ? ["Escopo operacional ainda não estruturado a partir dos documentos."]
      : [
          `${opts.qtdItens} itens/postos identificados na leitura automática.`,
          "Composição final de custos depende de confirmação de CCT, encargos e volumetria.",
        ],
    volumetria_sintese: funcoesUnicas.map((f) => f),
    duvidas: opts.lacunas.slice(0, 15),
    riscos: [
      ...opts.alertas.slice(0, 8),
      ...(opts.semItens
        ? ["Risco de proposta incompleta sem nova leitura ou anexos mais claros."]
        : []),
    ],
    oportunidades: opts.semItens
      ? []
      : [
          "Confirmar volumetria cedo habilita formação comercial alinhada ao padrão Seguro.",
          "Usar o chat da oportunidade para esclarecer cláusulas antes do dimensionamento fino.",
        ],
    pontos_atencao: [
      "Confirmar CCT e parâmetros (DA, tributos, lucro) no Dimensionamento.",
      "Validar quantidades e preços sem correspondente no catálogo.",
    ],
    proximos_passos: [
      "Revisar este briefing e as lacunas documentais.",
      "Confirmar parâmetros de precificação na aba Dimensionamento.",
      "Ajustar volumetria / planilha aberta.",
      "Gerar proposta comercial/técnica.",
    ],
  };
}

export function sinteseResumoEscopo(briefing: BriefingComercial): string {
  const base = briefing.objeto.trim();
  if (!base) return "";
  if (base.length <= 500) return base;
  return `${base.slice(0, 497)}…`;
}

export function formatarBriefingParaChat(briefing: BriefingComercial | null): string {
  if (!briefing) return "";
  const linhas: string[] = ["BRIEFING COMERCIAL (análise inicial):"];
  if (briefing.objeto) linhas.push(`Objeto: ${briefing.objeto}`);
  if (briefing.contexto_cliente)
    linhas.push(`Contexto: ${briefing.contexto_cliente}`);
  if (briefing.duvidas.length)
    linhas.push(`Dúvidas: ${briefing.duvidas.join(" | ")}`);
  if (briefing.riscos.length)
    linhas.push(`Riscos: ${briefing.riscos.join(" | ")}`);
  if (briefing.oportunidades.length)
    linhas.push(`Oportunidades: ${briefing.oportunidades.join(" | ")}`);
  if (briefing.pontos_atencao.length)
    linhas.push(`Pontos de atenção: ${briefing.pontos_atencao.join(" | ")}`);
  return linhas.join("\n").slice(0, 6000);
}

export function montarPromptBriefing(opts: {
  titulo: string;
  cliente?: string | null;
  objetoIA: string;
  lacunas: string[];
  funcoesResumo: string;
  itensResumo: string;
  trechoDocs: string;
}): string {
  return `Você é um analista comercial sênior de bids de serviços (segurança, facilities, limpeza) no Brasil.
Com base no pacote documental e na extração operacional abaixo, produza um BRIEFING COMERCIAL INTERNO para a equipe de propostas / diretoria.

Tom: analítico, direto, útil em apresentação de go/no-go. Não invente números, datas ou cláusulas que não estejam nos documentos.
Se algo não estiver claro, coloque em "duvidas" — não preencha com suposições.

Devolva APENAS um objeto JSON válido, sem markdown:

{
  "objeto": "1 a 2 parágrafos sobre o objeto e o que está sendo contratado",
  "contexto_cliente": "cliente, unidades/locais, prazo, modalidade se houver",
  "escopo_servicos": ["o que entra no escopo", "o que não está claro ou fica de fora"],
  "volumetria_sintese": ["síntese de postos/funções/itens relevantes (agregado)"],
  "duvidas": ["perguntas abertas / lacunas do pacote que a equipe deve esclarecer"],
  "riscos": ["técnicos, comerciais, contratuais, de prazo ou de habilitação"],
  "oportunidades": ["upsell, sinergia, diferenciais, pontos a explorar"],
  "pontos_atencao": ["SLA, CCT, EPIs, turnos, locais, exigências críticas"],
  "proximos_passos": ["checklist curto até dimensionamento e proposta"]
}

TÍTULO: ${opts.titulo}
CLIENTE: ${opts.cliente || "não informado"}
OBJETO EXTRAÍDO: ${opts.objetoIA || "(não informado)"}
LACUNAS JÁ DETECTADAS: ${opts.lacunas.length ? opts.lacunas.join("; ") : "(nenhuma)"}
FUNÇÕES/POSTOS: ${opts.funcoesResumo || "(nenhuma)"}
ITENS (amostra): ${opts.itensResumo || "(nenhum)"}

TRECHOS DOS DOCUMENTOS:
<<<DOCS
${opts.trechoDocs.slice(0, 28000)}
DOCS>>>`;
}
