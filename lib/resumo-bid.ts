import type { BriefingComercial } from "./briefing-comercial";

export type ResumoBidFonte = {
  documentoId: string | null;
  nome: string;
  localizador: string;
  trecho: string;
  pagina?: number;
};

export type ResumoBidAchado = {
  id: string;
  categoria: "prazo" | "requisito" | "risco" | "duvida" | "escopo" | "volumetria" | "oportunidade";
  prioridade: "critica" | "alta" | "normal";
  estado: "documentado" | "derivado" | "inferencia" | "nao_localizado";
  titulo: string;
  descricao: string;
  fontes: ResumoBidFonte[];
  data?: string;
  hora?: string;
  fuso?: string;
  pergunta?: string;
};

export type ResumoBidConflito = {
  id: string;
  titulo: string;
  descricao: string;
  fontes: ResumoBidFonte[];
};

export function verificarFontesDivergentes(conflitos: ResumoBidConflito[]): (achado: Pick<ResumoBidAchado, "fontes">) => boolean {
  const trechosPorLocal = new Map<string, string[]>();
  const local = (fonte: ResumoBidFonte) => JSON.stringify([fonte.documentoId, fonte.nome, fonte.localizador]);
  const normalizarTrecho = (trecho: string) => trecho.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  for (const { fontes } of conflitos) {
    for (const fonte of fontes) {
      const chave = local(fonte);
      const trechos = trechosPorLocal.get(chave) ?? [];
      const trecho = normalizarTrecho(fonte.trecho);
      if (!trecho) continue;
      trechos.push(trecho);
      trechosPorLocal.set(chave, trechos);
    }
  }
  return ({ fontes }) => fontes.some((fonte) => {
    const trechos = trechosPorLocal.get(local(fonte));
    const citacao = normalizarTrecho(fonte.trecho);
    return !!citacao && !!trechos?.some((trecho) => citacao.includes(trecho) || trecho.includes(citacao));
  });
}

export type ResumoBidDocumento = {
  documentoId: string | null;
  nome: string;
  estado: "completo" | "parcial" | "nao_lido";
  extraidos: number;
  analisados: number;
  total: number | null;
  avisos: string[];
  sha256?: string;
};

export type ResumoBidCamposCadastro = {
  valorEstimado: { valor: number; fontes: ResumoBidFonte[] } | null;
  dataLimite: { data: string; fontes: ResumoBidFonte[] } | null;
};

export type CadastroBid = {
  valorEstimado: number | null;
  prazo: string | null;
};

export type ResumoBidSecaoSintese = "agenda" | "participacao" | "escopo";

export type ResumoBidParagrafo = {
  texto: string;
  achados: string[];
};

export type ResumoBidSnapshot = {
  estado: "completo" | "parcial";
  objeto: string;
  achados: ResumoBidAchado[];
  conflitos: ResumoBidConflito[];
  documentos: ResumoBidDocumento[];
  avisos: string[];
  camposCadastro?: ResumoBidCamposCadastro;
  sintese?: Partial<Record<ResumoBidSecaoSintese, ResumoBidParagrafo[]>>;
};

export type ResumoBidRevisaoItem = {
  avaliacao: "a_verificar" | "atende" | "nao_atende";
  estado: "aberta" | "em_andamento" | "concluida";
  responsavel: string;
  prazo: string | null;
  pergunta: string;
};

export type ResumoBidRevisao = {
  itens: Record<string, ResumoBidRevisaoItem>;
  decisao: { valor: "go" | "no_go"; versaoId: string; justificativa: string } | null;
};

export type ResumoBidCustos = {
  custoMensal: number | null;
  gastoUnico: number | null;
  sobDemanda: number | null;
  precoComercial: number | null;
  itensSemPreco: number;
  itensSemQuantidade: number;
  provisorio?: boolean;
};

export type ResumoBidResposta = {
  success: true;
  indisponivel?: boolean;
  avisoCadastro?: string;
  cadastro: CadastroBid;
  versao: { id: string; geradoEm: string; assinatura: string; resumo: ResumoBidSnapshot } | null;
  legado: BriefingComercial | null;
  execucao: { id: string; estado: "running" | "published" | "failed"; erro: string | null } | null;
  desatualizado: boolean;
  revisao: { revision: number; dados: ResumoBidRevisao };
  custos: ResumoBidCustos | null;
};
