import ExcelJS from "exceljs";
import type { ItemUniversal } from "@/lib/dimensionamento";
import { itemEhAddonComercial } from "@/lib/formacao-comercial";
import type { BidPricingFuncao, BidPricingParams } from "@/lib/bid-pricing-params";

/**
 * Planilha de volumetria simples (etapa pós-bid Seguro).
 * Função / local / escala / qtd — sem custo nem formação comercial.
 */
export const VOLUMETRIA_LAYOUT_VERSION = "bidmaster-volumetria-v1";

export type LinhaVolumetria = {
  sequencia: number;
  funcao: string;
  local: string;
  endereco: string;
  escala: string;
  quantidade_postos: number | null;
  efetivo_por_posto: number | null;
  observacoes: string;
  origem: string;
};

export type VolumetriaExportInput = {
  bidId: string;
  titulo?: string | null;
  cliente?: string | null;
  uf?: string | null;
  itens: ItemUniversal[];
  params?: BidPricingParams | null;
};

const thin = { style: "thin" as const };
const BORDA = { top: thin, left: thin, bottom: thin, right: thin };
const HEADER_FILL = "FF1F4E79";
const ZEBRA = "FFF2F2F2";

function texto(v: unknown): string {
  return String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function numPositivo(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Linhas lixo da planilha aberta / add-ons comerciais. */
export function itemElegivelVolumetria(item: ItemUniversal): boolean {
  if (itemEhAddonComercial(item)) return false;
  const grupo = String(item.grupo ?? "").toUpperCase();
  if (grupo && grupo !== "MAO_DE_OBRA") return false;

  const nome = texto(item.item ?? item.nome);
  const funcao = texto(item.funcao);
  if (!nome && !funcao) return false;
  if (/^equipamentos?\s+e\s+treinamentos?$/i.test(nome)) return false;
  if (/^\d+$/.test(nome) || /^\d+$/.test(funcao)) return false;
  return true;
}

function parseLocalEndereco(item: ItemUniversal): {
  funcao: string;
  local: string;
  endereco: string;
} {
  const rawNome = texto(item.item ?? item.nome);
  const funcaoExplicit = texto(item.funcao);
  let local = "";
  let endereco = "";

  // 1) trecho_origem é a fonte canônica de local/endereço (produção).
  const trecho = texto(item.trecho_origem);
  if (trecho) {
    const parts = trecho.split("|").map((p) => p.trim()).filter(Boolean);
    if (parts[0]) local = parts[0];
    if (parts[1]) endereco = parts[1];
    else if (
      parts[0] &&
      /,\s*[A-Z]{2}\b|\d{5}-?\d{3}/i.test(parts[0]) &&
      !endereco
    ) {
      endereco = parts[0];
      local = "";
    }
  }

  // 2) Se ainda sem local, extrair do nome. Preferir travessão (—/–);
  //    hífen ASCII só quando NÃO há função explícita (cargos tipo
  //    "CONTROLADOR - SEG A SEX" quebram o split no primeiro "-").
  if (!local && rawNome) {
    if (funcaoExplicit) {
      const escaped = funcaoExplicit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const strip = rawNome.match(
        new RegExp(`^${escaped}\\s*[—–-]\\s*(.+)$`, "i")
      );
      if (strip) local = texto(strip[1]);
    } else {
      const emDash = rawNome.match(/^(.+?)\s+[—–]\s+(.+)$/);
      if (emDash) {
        local = texto(emDash[2]);
      } else {
        const hyphen = rawNome.match(/^(.+?)\s+-\s+(.+)$/);
        if (hyphen) local = texto(hyphen[2]);
      }
    }
  }

  let funcao = funcaoExplicit;
  if (!funcao) {
    const emDash = rawNome.match(/^(.+?)\s+[—–]\s+(.+)$/);
    const hyphen = !emDash ? rawNome.match(/^(.+?)\s+-\s+(.+)$/) : null;
    funcao = texto((emDash || hyphen)?.[1]) || rawNome || "Posto";
  }

  return { funcao, local, endereco };
}

function parseEscalaEfetivo(item: ItemUniversal): {
  escala: string;
  efetivo: number | null;
} {
  const obs = texto(item.observacoes);
  const escalaMatch = obs.match(/Escala\s+([^·|]+)/i);
  const efetivoMatch = obs.match(/Efetivo\/posto\s+(\d+(?:[.,]\d+)?)/i);
  return {
    escala: escalaMatch ? texto(escalaMatch[1]) : "",
    efetivo: efetivoMatch
      ? numPositivo(efetivoMatch[1].replace(",", "."))
      : null,
  };
}

function linhasDeItens(itens: ItemUniversal[]): LinhaVolumetria[] {
  const elegiveis = itens.filter(itemElegivelVolumetria);
  return elegiveis.map((item, idx) => {
    const { funcao, local, endereco } = parseLocalEndereco(item);
    const { escala, efetivo } = parseEscalaEfetivo(item);
    return {
      sequencia: idx + 1,
      funcao,
      local,
      endereco,
      escala,
      quantidade_postos: numPositivo(item.quantidade),
      efetivo_por_posto: efetivo,
      observacoes: texto(item.observacoes),
      origem: texto(item.origem) || "dimensionamento",
    };
  });
}

function linhasDeFuncoesParams(
  funcoes: BidPricingFuncao[]
): LinhaVolumetria[] {
  return funcoes
    .filter((f) => texto(f.nome))
    .map((f, idx) => ({
      sequencia: idx + 1,
      funcao: texto(f.nome),
      local: texto(f.trecho),
      endereco: "",
      escala: texto(f.escala),
      quantidade_postos: numPositivo(f.quantidade_postos),
      efetivo_por_posto: null,
      observacoes: "",
      origem: "bid_pricing_params",
    }));
}

export function montarLinhasVolumetria(
  input: VolumetriaExportInput
): LinhaVolumetria[] {
  const deItens = linhasDeItens(input.itens);
  if (deItens.length > 0) return deItens;
  const funcoes = input.params?.funcoes ?? [];
  return linhasDeFuncoesParams(funcoes);
}

export function totaisVolumetria(linhas: LinhaVolumetria[]) {
  const postos = linhas.reduce(
    (acc, l) => acc + (l.quantidade_postos ?? 0),
    0
  );
  const efetivo = linhas.reduce((acc, l) => {
    const q = l.quantidade_postos ?? 0;
    const e = l.efetivo_por_posto;
    if (e == null) return acc;
    return acc + q * e;
  }, 0);
  const locais = new Set(
    linhas.map((l) => l.local).filter((x) => x.length > 0)
  );
  return {
    linhas: linhas.length,
    postos,
    efetivo_estimado: efetivo > 0 ? efetivo : null,
    locais: locais.size,
  };
}

export async function gerarXlsxVolumetria(
  input: VolumetriaExportInput
): Promise<Buffer> {
  const linhas = montarLinhasVolumetria(input);
  const totais = totaisVolumetria(linhas);
  const wb = new ExcelJS.Workbook();
  wb.creator = "BidMaster";
  wb.created = new Date();

  const meta = wb.addWorksheet("META");
  meta.getColumn(1).width = 28;
  meta.getColumn(2).width = 56;
  const metaRows: Array<[string, string | number]> = [
    ["layout_version", VOLUMETRIA_LAYOUT_VERSION],
    ["bid_id", input.bidId],
    ["titulo", input.titulo ?? ""],
    ["cliente", input.cliente ?? ""],
    ["uf", input.uf ?? input.params?.uf ?? ""],
    ["gerado_em", new Date().toISOString()],
    ["linhas", totais.linhas],
    ["total_postos", totais.postos],
    ["locais", totais.locais],
    [
      "nota",
      "Volumetria simples (pós-bid). Sem custos — base para planilha aberta e proposta.",
    ],
  ];
  for (const [k, v] of metaRows) {
    const row = meta.addRow([k, v]);
    row.getCell(1).font = { bold: true };
  }

  const ws = wb.addWorksheet("VOLUMETRIA");
  ws.views = [{ state: "frozen", ySplit: 1 }];

  const headers = [
    "#",
    "Função",
    "Local / Unidade",
    "Endereço",
    "Escala",
    "Qtd postos",
    "Efetivo/posto",
    "Origem",
    "Observações",
  ];
  const headerRow = ws.addRow(headers);
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: HEADER_FILL },
    };
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.border = BORDA;
    cell.alignment = { vertical: "middle", wrapText: true };
  });
  headerRow.height = 22;

  for (const linha of linhas) {
    const row = ws.addRow([
      linha.sequencia,
      linha.funcao,
      linha.local,
      linha.endereco,
      linha.escala,
      linha.quantidade_postos,
      linha.efetivo_por_posto,
      linha.origem,
      linha.observacoes,
    ]);
    row.eachCell((cell, col) => {
      cell.border = BORDA;
      cell.alignment = {
        vertical: "middle",
        wrapText: col === 9,
      };
      if (linha.sequencia % 2 === 0) {
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: ZEBRA },
        };
      }
    });
  }

  const tot = ws.addRow([
    "",
    "TOTAL",
    `${totais.locais} local(is)`,
    "",
    "",
    totais.postos,
    totais.efetivo_estimado,
    "",
    `${totais.linhas} linha(s) de posto`,
  ]);
  tot.eachCell((cell) => {
    cell.font = { bold: true };
    cell.border = BORDA;
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFFF2CC" },
    };
  });

  ws.getColumn(1).width = 6;
  ws.getColumn(2).width = 42;
  ws.getColumn(3).width = 36;
  ws.getColumn(4).width = 42;
  ws.getColumn(5).width = 28;
  ws.getColumn(6).width = 12;
  ws.getColumn(7).width = 14;
  ws.getColumn(8).width = 18;
  ws.getColumn(9).width = 48;

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
