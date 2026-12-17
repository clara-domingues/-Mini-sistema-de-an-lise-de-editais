/** Abas do workflow do bid (ficha). */
export const BID_ABAS = [
  { id: "resumo", label: "Resumo", hint: "Prazos, exigências e riscos" },
  { id: "dimensionamento", label: "Dimensionamento", hint: "Custo + volumetria" },
  { id: "proposta", label: "Proposta", hint: "Comercial / técnica" },
] as const;

export type BidAbaId = (typeof BID_ABAS)[number]["id"];

export function parseBidAba(raw: string | null | undefined): BidAbaId {
  if (raw === "dimensionamento" || raw === "proposta" || raw === "resumo") {
    return raw;
  }
  return "resumo";
}

/** Mapeia status Kanban legado → etapa do workflow (para lista). */
export function etapaDoStatus(status: string): {
  aba: BidAbaId;
  label: string;
} {
  const s = (status || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_");

  if (s === "propostas" || s === "concluido") {
    return { aba: "proposta", label: "Proposta" };
  }
  if (
    s === "dimensionamento" ||
    s === "diagnostico"
  ) {
    return { aba: "dimensionamento", label: "Dimensionamento" };
  }
  return { aba: "resumo", label: "Resumo" };
}
