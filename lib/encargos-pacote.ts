/**
 * Pacote versionado de encargos (insumo da CCT).
 * Motor continua somando os campos BidPricingEncargos; o pacote
 * dá nome, versão e breakdown auditável do que antes era só outros_pct.
 */
import {
  ENCARGOS_DEFAULT,
  type BidPricingEncargos,
} from "@/lib/bid-pricing-params";

export type EncargoPacoteItem = {
  codigo: string;
  nome: string;
  pct: number;
};

export type EncargosPacoteMeta = {
  nome: string;
  versao: string;
  fonte?: string;
};

/** Encargos persistidos na CCT/bid, com metadados de pacote. */
export type EncargosComPacote = BidPricingEncargos & {
  pacote?: EncargosPacoteMeta;
  /** Detalhamento do bloco "outros" (soma ≈ outros_pct). */
  outros_itens?: EncargoPacoteItem[];
};

const LEGAL: EncargoPacoteItem[] = [
  { codigo: "fgts", nome: "FGTS", pct: 8 },
  { codigo: "inss_patronal", nome: "INSS patronal", pct: 20 },
  { codigo: "rat", nome: "RAT / SAT", pct: 3 },
  { codigo: "terceiros", nome: "Terceiros / Sistema S", pct: 5.8 },
  { codigo: "decimo_terceiro", nome: "13º salário", pct: 8.33 },
  { codigo: "ferias", nome: "Férias", pct: 8.33 },
  { codigo: "terco_ferias", nome: "1/3 férias", pct: 2.78 },
  { codigo: "aviso_previo", nome: "Aviso prévio", pct: 1.39 },
];

/**
 * Pacote vigilância CE 2026 — total 83,02% (fator dominante na planilha
 * aberta Seguro Unimed). "Outros" decomposto; não é mais caixa-preta.
 */
export const PACOTE_VIGILANCIA_CE_2026: EncargosComPacote = {
  pacote: {
    nome: "vigilância CE 2026",
    versao: "2026.1",
    fonte:
      "Componentes legais BR + provisões CCT; total alinhado ao fator ~83,02% da planilha aberta comercial CE",
  },
  fgts_pct: 8,
  inss_patronal_pct: 20,
  rat_pct: 3,
  terceiros_pct: 5.8,
  decimo_terceiro_pct: 8.33,
  ferias_pct: 8.33,
  terco_ferias_pct: 2.78,
  aviso_previo_pct: 1.39,
  outros_pct: 25.39,
  outros_descricao:
    "Provisão multa FGTS + incidência sobre provisões + seguro/assistência CCT (pacote vigilância CE 2026.1)",
  outros_itens: [
    { codigo: "multa_fgts", nome: "Provisão multa FGTS 40%", pct: 3.2 },
    {
      codigo: "incidencia_provisoes",
      nome: "Incidência encargos sobre 13º/férias/aviso",
      pct: 7.93,
    },
    {
      codigo: "seguro_assistencia_cct",
      nome: "Seguro vida / assistência / provisões CCT",
      pct: 14.26,
    },
  ],
};

export const PACOTES_ENCARGOS = {
  "vigilancia-ce-2026": PACOTE_VIGILANCIA_CE_2026,
} as const;

export type IdPacoteEncargos = keyof typeof PACOTES_ENCARGOS;

export function breakdownPacote(enc: EncargosComPacote): EncargoPacoteItem[] {
  const legais = LEGAL.map((i) => {
    const map: Record<string, number | undefined> = {
      fgts: enc.fgts_pct,
      inss_patronal: enc.inss_patronal_pct,
      rat: enc.rat_pct,
      terceiros: enc.terceiros_pct,
      decimo_terceiro: enc.decimo_terceiro_pct,
      ferias: enc.ferias_pct,
      terco_ferias: enc.terco_ferias_pct,
      aviso_previo: enc.aviso_previo_pct,
    };
    return { ...i, pct: map[i.codigo] ?? i.pct };
  });
  const outros =
    enc.outros_itens && enc.outros_itens.length > 0
      ? enc.outros_itens
      : enc.outros_pct && enc.outros_pct > 0
        ? [
            {
              codigo: "outros",
              nome: enc.outros_descricao || "Outros encargos",
              pct: enc.outros_pct,
            },
          ]
        : [];
  return [...legais, ...outros];
}

export function totalPacotePct(enc: EncargosComPacote): number {
  return (
    (enc.fgts_pct ?? 0) +
    (enc.inss_patronal_pct ?? 0) +
    (enc.rat_pct ?? 0) +
    (enc.terceiros_pct ?? 0) +
    (enc.decimo_terceiro_pct ?? 0) +
    (enc.ferias_pct ?? 0) +
    (enc.terco_ferias_pct ?? 0) +
    (enc.aviso_previo_pct ?? 0) +
    (enc.outros_pct ?? 0)
  );
}

export function rotuloPacote(enc: EncargosComPacote | null | undefined): string {
  if (!enc?.pacote?.nome) return "sem pacote nomeado";
  const v = enc.pacote.versao ? ` ${enc.pacote.versao}` : "";
  return `${enc.pacote.nome}${v}`;
}

/** Garante soma dos outros_itens ≈ outros_pct (tolerância 0,05). */
export function validarPacote(enc: EncargosComPacote): string[] {
  const avisos: string[] = [];
  if (!enc.pacote?.nome) avisos.push("Pacote sem nome.");
  const outros = enc.outros_itens ?? [];
  if (outros.length > 0) {
    const soma = outros.reduce((a, i) => a + (Number(i.pct) || 0), 0);
    const alvo = Number(enc.outros_pct) || 0;
    if (Math.abs(soma - alvo) > 0.05) {
      avisos.push(
        `outros_itens somam ${soma.toFixed(2)}% ≠ outros_pct ${alvo.toFixed(2)}%.`
      );
    }
  }
  return avisos;
}

export function encargosDoPacote(
  id: IdPacoteEncargos = "vigilancia-ce-2026"
): EncargosComPacote {
  return structuredClone(PACOTES_ENCARGOS[id]);
}

export function mesclarComDefault(
  raw: EncargosComPacote | null | undefined
): EncargosComPacote {
  return {
    ...ENCARGOS_DEFAULT,
    ...(raw ?? {}),
  };
}
