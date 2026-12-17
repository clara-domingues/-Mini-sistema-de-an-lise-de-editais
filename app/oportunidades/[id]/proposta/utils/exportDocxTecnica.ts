import {
  AlignmentType,
  Document,
  Packer,
  Paragraph,
  TextRun,
} from "docx";
import type { RascunhoProposta } from "@/lib/montar-proposta-do-bid";

function p(text: string, opts?: { bold?: boolean; after?: number }) {
  return new Paragraph({
    spacing: { after: opts?.after ?? 120 },
    children: [new TextRun({ text, bold: opts?.bold })],
  });
}

export async function gerarDocumentoPropostaTecnica(
  draft: RascunhoProposta["tecnica"],
  meta?: { empresa?: string; cnpj?: string }
) {
  const local = [draft.cidade, draft.uf].filter(Boolean).join(" / ") || "a definir";
  const children = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [
        new TextRun({
          text: "PROPOSTA TÉCNICA — RASCUNHO",
          bold: true,
          size: 32,
        }),
      ],
    }),
    p(`Cliente: ${draft.cliente}`, { bold: true }),
    p(`Objeto: ${draft.objeto}`),
    p(`Local de execução: ${local}`),
    p(`CCT de referência: ${draft.cct || "não vinculada"}`),
    p(""),
    p("1. Escopo técnico", { bold: true, after: 80 }),
    p(
      draft.resumoEscopo ||
        "Escopo a ser detalhado a partir do termo de referência e do dimensionamento."
    ),
    p(""),
    p("2. Dimensionamento de postos / funções", { bold: true, after: 80 }),
    ...(draft.funcoes.length
      ? draft.funcoes.map((f) =>
          p(
            `• ${f.nome}${f.postos != null ? ` — ${f.postos} posto(s)` : ""}${
              f.escala ? ` — escala ${f.escala}` : ""
            }`
          )
        )
      : [p("• Funções ainda não confirmadas no bid.")]),
    p(""),
    p("3. Metodologia e mobilização (modelo Seguro — rascunho)", {
      bold: true,
      after: 80,
    }),
    p(
      "A equipe será dimensionada conforme o escopo do BID, com supervisão operacional, rotinas de inspeção e registro de ocorrências. A mobilização observará prazos do edital e disponibilidade de efetivo/qualificação exigida."
    ),
    p(""),
    p("4. SSMA / SESMT", { bold: true, after: 80 }),
    p(
      "Serão observados os requisitos de saúde e segurança do trabalho aplicáveis (EPIs, exames e treinamentos previstos no dimensionamento e na CCT), com documentação disponível para auditoria."
    ),
    p(""),
    p("5. Premissas e pendências", { bold: true, after: 80 }),
    ...(draft.premissas.length
      ? draft.premissas.map((x) => p(`• ${x}`))
      : [p("• Sem premissas adicionais registradas.")]),
    ...(draft.alertas.length
      ? [p(""), p("Alertas:", { bold: true }), ...draft.alertas.map((a) => p(`• ${a}`))]
      : []),
    p(""),
    p(
      `${meta?.empresa || "Empresa proponente"}${meta?.cnpj ? ` — CNPJ ${meta.cnpj}` : ""}`
    ),
    p("Documento gerado automaticamente pelo BidMaster (rascunho para revisão humana)."),
  ];

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });

  const blob = await Packer.toBlob(doc);
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Proposta_Tecnica_${draft.cliente.replace(/\s+/g, "_") || "rascunho"}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}
