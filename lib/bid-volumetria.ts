/**
 * Volumetria formal do bid — etapa entre RFP/RFI e planilha aberta.
 */
import type { ItemUniversal } from "@/lib/dimensionamento";
import {
  type LinhaVolumetria,
  totaisVolumetria,
} from "@/lib/exportVolumetria";

export type BidVolumetriaStatus = "draft" | "confirmed";

export type BidVolumetria = {
  bid_id: string;
  tenant_id: string;
  status: BidVolumetriaStatus;
  linhas: LinhaVolumetria[];
  source: "dimensionamento" | "params" | "manual" | "import";
  notes: string | null;
  confirmed_at: string | null;
  confirmed_by: string | null;
  created_at?: string;
  updated_at?: string;
};

function texto(v: unknown) {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function numPositivo(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function normalizarLinhasVolumetria(raw: unknown): LinhaVolumetria[] {
  if (!Array.isArray(raw)) return [];
  const out: LinhaVolumetria[] = [];
  for (let i = 0; i < raw.length; i++) {
    const row = raw[i];
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const funcao = texto(r.funcao);
    if (!funcao) continue;
    out.push({
      sequencia: Number(r.sequencia) > 0 ? Number(r.sequencia) : out.length + 1,
      funcao,
      local: texto(r.local),
      endereco: texto(r.endereco),
      escala: texto(r.escala),
      quantidade_postos: numPositivo(r.quantidade_postos) ?? 1,
      efetivo_por_posto: numPositivo(r.efetivo_por_posto),
      observacoes: texto(r.observacoes),
      origem: texto(r.origem) || "manual",
    });
  }
  return out.map((l, idx) => ({ ...l, sequencia: idx + 1 }));
}

/** Itens MO só estruturais — entrada do motor de planilha aberta. */
export function itensDeLinhasVolumetria(
  linhas: LinhaVolumetria[]
): ItemUniversal[] {
  return linhas.map((l, i) => ({
    id: `vol-confirmada-${i + 1}`,
    item: l.local ? `${l.funcao} — ${l.local}` : l.funcao,
    nome: l.local ? `${l.funcao} — ${l.local}` : l.funcao,
    grupo: "MAO_DE_OBRA" as const,
    unidade: "posto",
    quantidade: Math.max(1, Number(l.quantidade_postos) || 1),
    preco_unitario: null,
    preco_unitario_estimado: null,
    periodicidade: "MENSAL" as const,
    funcao: l.funcao,
    origem: "edital" as const,
    requer_validacao: false,
    observacoes: [
      l.escala ? `Escala ${l.escala}` : null,
      l.efetivo_por_posto != null
        ? `Efetivo/posto ${l.efetivo_por_posto}`
        : null,
      "Volumetria confirmada",
    ]
      .filter(Boolean)
      .join(" · "),
    trecho_origem: [l.local, l.endereco].filter(Boolean).join(" | ") || null,
  }));
}

export function resumoVolumetria(linhas: LinhaVolumetria[]) {
  return totaisVolumetria(linhas);
}

export function volumetriaConfirmada(
  row: BidVolumetria | null | undefined
): boolean {
  return (
    !!row &&
    row.status === "confirmed" &&
    Array.isArray(row.linhas) &&
    row.linhas.length > 0
  );
}
