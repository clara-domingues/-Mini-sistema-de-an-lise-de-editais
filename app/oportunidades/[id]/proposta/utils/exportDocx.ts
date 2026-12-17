/**
 * Proposta comercial no layout RESUMO Seguro:
 * por local → FUNÇÃO | HORÁRIO | POSTOS | COLAB | VU | RESERVA | VU+RESERVA | TOTAL
 */
import {
  Document,
  Paragraph,
  TextRun,
  Packer,
  Table,
  TableRow,
  TableCell,
  WidthType,
  AlignmentType,
  BorderStyle,
  type Table as DocxTable,
} from "docx";
import { CommercialProposalInput } from "../types/proposal";
import type {
  QuadroValorLinha,
  RascunhoProposta,
} from "@/lib/montar-proposta-do-bid";

const thin = { style: BorderStyle.SINGLE, size: 4, color: "999999" };
const borders = {
  top: thin,
  bottom: thin,
  left: thin,
  right: thin,
};

function brl(val: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(val);
}

function cell(
  text: string,
  opts: {
    bold?: boolean;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    fill?: string;
    width?: number;
    color?: string;
  } = {}
) {
  return new TableCell({
    width: opts.width
      ? { size: opts.width, type: WidthType.DXA }
      : undefined,
    shading: opts.fill ? { fill: opts.fill } : undefined,
    borders,
    children: [
      new Paragraph({
        alignment: opts.align ?? AlignmentType.LEFT,
        children: [
          new TextRun({
            text,
            bold: opts.bold,
            size: 16,
            font: "Calibri",
            color: opts.color,
          }),
        ],
      }),
    ],
  });
}

function headerRow() {
  const headers = [
    ["FUNÇÃO", 2200],
    ["HORÁRIO", 1800],
    ["POSTOS", 700],
    ["COLAB", 700],
    ["VALOR UNITÁRIO", 1200],
    ["RESERVA TÉCNICA E PREPOSTOS", 1400],
    ["VU + RESERVA", 1200],
    ["VALOR TOTAL", 1200],
  ] as const;
  return new TableRow({
    children: headers.map(([h, w]) =>
      cell(h, {
        bold: true,
        fill: "1F4E79",
        color: "FFFFFF",
        width: w,
        align: AlignmentType.CENTER,
      })
    ),
  });
}

function linhaPosto(l: QuadroValorLinha) {
  return new TableRow({
    children: [
      cell(l.funcao || l.descricao, { width: 2200 }),
      cell(l.escala || "—", { width: 1800 }),
      cell(l.quantidade == null ? "—" : String(l.quantidade), {
        align: AlignmentType.CENTER,
        width: 700,
      }),
      cell(l.efetivo == null ? "—" : String(l.efetivo), {
        align: AlignmentType.CENTER,
        width: 700,
      }),
      cell(l.valorUnitario == null ? "—" : brl(l.valorUnitario), {
        align: AlignmentType.RIGHT,
        width: 1200,
      }),
      cell(l.reservaPorPosto == null ? "—" : brl(l.reservaPorPosto), {
        align: AlignmentType.RIGHT,
        width: 1400,
      }),
      cell(l.valorComReserva == null ? "—" : brl(l.valorComReserva), {
        align: AlignmentType.RIGHT,
        width: 1200,
      }),
      cell(l.totalLinha == null ? "—" : brl(l.totalLinha), {
        align: AlignmentType.RIGHT,
        width: 1200,
        bold: true,
      }),
    ],
  });
}

function subtotalRow(label: string, valor: number) {
  return new TableRow({
    children: [
      cell(label, { bold: true, fill: "E8EEF4", width: 2200 }),
      cell("", { fill: "E8EEF4", width: 1800 }),
      cell("", { fill: "E8EEF4", width: 700 }),
      cell("", { fill: "E8EEF4", width: 700 }),
      cell("", { fill: "E8EEF4", width: 1200 }),
      cell("", { fill: "E8EEF4", width: 1400 }),
      cell("", { fill: "E8EEF4", width: 1200 }),
      cell(brl(valor), {
        bold: true,
        fill: "E8EEF4",
        align: AlignmentType.RIGHT,
        width: 1200,
      }),
    ],
  });
}

export type ExtrasPropostaComercial = {
  quadroValores?: QuadroValorLinha[];
  resumoPorLocal?: RascunhoProposta["resumoPorLocal"];
  addonsResumo?: QuadroValorLinha[];
  valorMensalSugerido?: number;
  valorGlobal?: number;
  formacao?: RascunhoProposta["formacao"];
  condicoesPagamento?: string;
  validadeProposta?: string;
  uf?: string | null;
  cct?: string | null;
};

/** Monta o Document (servidor ou browser). */
export function montarDocumentoPropostaComercial(
  input: CommercialProposalInput,
  extras: ExtrasPropostaComercial = {}
): Document {
  const porLocal =
    extras.resumoPorLocal && extras.resumoPorLocal.length > 0
      ? extras.resumoPorLocal
      : [
          {
            local: "Postos",
            endereco: "",
            linhas: (extras.quadroValores ?? []).filter((l) => !l.ehAddon),
            subtotal: (extras.quadroValores ?? [])
              .filter((l) => !l.ehAddon)
              .reduce((s, l) => s + (l.totalLinha ?? 0), 0),
          },
        ];

  const addons = extras.addonsResumo ?? [];
  const valorMensal = extras.valorMensalSugerido ?? 0;
  const valorGlobal =
    extras.valorGlobal ??
    (valorMensal > 0 ? valorMensal * (input.prazoMeses || 12) : 0);

  const children: (Paragraph | DocxTable)[] = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: "PROPOSTA COMERCIAL",
          bold: true,
          size: 32,
          font: "Calibri",
          color: "1F4E79",
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 280 },
      children: [
        new TextRun({
          text: "RESUMO — Segurança Patrimonial (layout Seguro)",
          size: 20,
          font: "Calibri",
          color: "666666",
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({ text: "Cliente: ", bold: true, size: 20 }),
        new TextRun({ text: input.cliente, size: 20 }),
      ],
    }),
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({ text: "Objeto: ", bold: true, size: 20 }),
        new TextRun({ text: input.objeto, size: 20 }),
      ],
    }),
    new Paragraph({
      spacing: { after: 60 },
      children: [
        new TextRun({ text: "Prazo: ", bold: true, size: 20 }),
        new TextRun({ text: `${input.prazoMeses} meses`, size: 20 }),
      ],
    }),
  ];

  if (extras.uf) {
    children.push(
      new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({ text: "UF / CCT: ", bold: true, size: 20 }),
          new TextRun({
            text: `${extras.uf}${extras.cct ? ` — ${extras.cct}` : ""}`,
            size: 20,
          }),
        ],
      })
    );
  }
  if (extras.condicoesPagamento) {
    children.push(
      new Paragraph({
        spacing: { after: 60 },
        children: [
          new TextRun({ text: "Pagamento: ", bold: true, size: 20 }),
          new TextRun({ text: extras.condicoesPagamento, size: 20 }),
        ],
      })
    );
  }
  if (extras.validadeProposta) {
    children.push(
      new Paragraph({
        spacing: { after: 200 },
        children: [
          new TextRun({ text: "Validade: ", bold: true, size: 20 }),
          new TextRun({ text: extras.validadeProposta, size: 20 }),
        ],
      })
    );
  }

  for (const grupo of porLocal) {
    children.push(
      new Paragraph({
        spacing: { before: 240, after: 40 },
        children: [
          new TextRun({
            text: grupo.local.toUpperCase(),
            bold: true,
            size: 22,
            font: "Calibri",
            color: "1F4E79",
          }),
        ],
      })
    );
    if (grupo.endereco) {
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({ text: "ENDEREÇO: ", bold: true, size: 16 }),
            new TextRun({ text: grupo.endereco, size: 16 }),
          ],
        })
      );
    }
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          headerRow(),
          ...grupo.linhas.map(linhaPosto),
          subtotalRow("SUBTOTAL", grupo.subtotal),
        ],
      })
    );
  }

  if (addons.length > 0) {
    children.push(
      new Paragraph({
        spacing: { before: 280, after: 80 },
        children: [
          new TextRun({
            text: "ADD-ONS COMERCIAIS",
            bold: true,
            size: 22,
            color: "1F4E79",
          }),
        ],
      })
    );
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              cell("Descrição", {
                bold: true,
                fill: "1F4E79",
                color: "FFFFFF",
                width: 7000,
              }),
              cell("Valor mensal", {
                bold: true,
                fill: "1F4E79",
                color: "FFFFFF",
                align: AlignmentType.RIGHT,
                width: 2400,
              }),
            ],
          }),
          ...addons.map(
            (a) =>
              new TableRow({
                children: [
                  cell(a.descricao, { width: 7000 }),
                  cell(
                    a.totalLinha != null || a.custoMensal != null
                      ? brl(a.totalLinha ?? a.custoMensal ?? 0)
                      : "—",
                    { align: AlignmentType.RIGHT, width: 2400 }
                  ),
                ],
              })
          ),
        ],
      })
    );
  }

  if (extras.formacao) {
    children.push(
      new Paragraph({
        spacing: { before: 280, after: 80 },
        children: [
          new TextRun({
            text: "FORMAÇÃO DE PREÇO (por dentro)",
            bold: true,
            size: 22,
            color: "1F4E79",
          }),
        ],
      })
    );
    children.push(
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({
            text: `Custo MO: ${brl(extras.formacao.custo_total_mensal)} → por dentro: ${brl(extras.formacao.preco_final_mensal)} (DA ${extras.formacao.percentual_despesas_administrativas}% · tributos ${extras.formacao.percentual_impostos}% · lucro ${extras.formacao.percentual_lucro}%)`,
            size: 18,
          }),
        ],
      })
    );
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: `Add-ons no consolidado: ${brl(extras.formacao.addons_mensal ?? 0)}`,
            size: 18,
          }),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      spacing: { before: 200, after: 80 },
      children: [
        new TextRun({
          text: "TOTAL GERAL",
          bold: true,
          size: 24,
          color: "1F4E79",
        }),
      ],
    })
  );
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            cell("Valor mensal", { bold: true, fill: "FEF3C7", width: 6000 }),
            cell(brl(valorMensal), {
              bold: true,
              fill: "FEF3C7",
              align: AlignmentType.RIGHT,
              width: 3400,
            }),
          ],
        }),
        new TableRow({
          children: [
            cell(`Valor global (${input.prazoMeses} meses)`, {
              bold: true,
              fill: "FDE68A",
              width: 6000,
            }),
            cell(brl(valorGlobal), {
              bold: true,
              fill: "FDE68A",
              align: AlignmentType.RIGHT,
              width: 3400,
            }),
          ],
        }),
      ],
    })
  );

  return new Document({
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 720,
              bottom: 720,
              left: 720,
              right: 720,
            },
          },
        },
        children,
      },
    ],
  });
}

/** Download no browser (UI). */
export async function gerarDocumentoProposta(
  input: CommercialProposalInput,
  extras: ExtrasPropostaComercial = {}
) {
  const doc = montarDocumentoPropostaComercial(input, extras);
  const blob = await Packer.toBlob(doc);
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Proposta_Comercial_RESUMO_${input.cliente.replace(/\s+/g, "_")}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

/** Buffer para scripts E2E / servidor. */
export async function gerarDocumentoPropostaBuffer(
  input: CommercialProposalInput,
  extras: ExtrasPropostaComercial = {}
): Promise<Buffer> {
  const doc = montarDocumentoPropostaComercial(input, extras);
  return Buffer.from(await Packer.toBuffer(doc));
}
