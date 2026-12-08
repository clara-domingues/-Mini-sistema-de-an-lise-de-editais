
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import ExcelJS from "exceljs";

export type FormatoDocumento = "pdf" | "docx" | "xlsx";

export type ResultadoDocumento = {
  sucesso: boolean;
  nomeArquivo: string;
  formato: FormatoDocumento | null;
  texto: string;
  paginas: number | null;
  precisaOcr: boolean;
  aviso: string | null;
  erro: string | null;
};

const LIMITE_ARQUIVO_BYTES = 15 * 1024 * 1024;
const LIMITE_PAGINAS_PDF = 100;
const LIMITE_TEXTO_CARACTERES = 150_000;

const LIMITE_ABAS_EXCEL = 20;
const LIMITE_LINHAS_EXCEL = 5_000;
const LIMITE_CELULAS_EXCEL = 50_000;

function resultadoErro(
  nomeArquivo: string,
  erro: string,
  formato: FormatoDocumento | null = null
): ResultadoDocumento {
  return {
    sucesso: false,
    nomeArquivo,
    formato,
    texto: "",
    paginas: null,
    precisaOcr: false,
    aviso: null,
    erro,
  };
}

function limitarTexto(texto: string): {
  texto: string;
  limitado: boolean;
} {
  if (texto.length <= LIMITE_TEXTO_CARACTERES) {
    return { texto, limitado: false };
  }

  return {
    texto: texto.slice(0, LIMITE_TEXTO_CARACTERES),
    limitado: true,
  };
}

function normalizarTexto(texto: string): string {
  return texto
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function lerPdf(
  arquivo: Buffer,
  nomeArquivo: string
): Promise<ResultadoDocumento> {
  if (arquivo.length < 5 || arquivo.toString("ascii", 0, 5) !== "%PDF-") {
    return resultadoErro(
      nomeArquivo,
      "O arquivo não possui uma assinatura válida de PDF.",
      "pdf"
    );
  }

  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | null = null;

  try {
    pdf = await getDocumentProxy(new Uint8Array(arquivo), {
      maxImageSize: 16_777_216,
    });

    const totalPaginas = pdf.numPages;

    if (!totalPaginas || totalPaginas < 1) {
      return resultadoErro(
        nomeArquivo,
        "O PDF não possui páginas válidas.",
        "pdf"
      );
    }

    const quantidadePaginas = Math.min(
      totalPaginas,
      LIMITE_PAGINAS_PDF
    );

    const paginas = Array.from(
      { length: quantidadePaginas },
      (_, indice) => indice + 1
    );

    const extracao = await extractText(pdf, {
      mergePages: true,
      pages: paginas,
    });

    const textoOriginal =
      typeof extracao.text === "string"
        ? extracao.text
        : extracao.text.join("\n");

    const textoNormalizado = normalizarTexto(textoOriginal);
    const resultado = limitarTexto(textoNormalizado);

    const precisaOcr =
      textoNormalizado.replace(/\s/g, "").length < 50;

    let aviso: string | null = null;

    if (totalPaginas > LIMITE_PAGINAS_PDF) {
      aviso = `Foram extraídas somente as primeiras ${LIMITE_PAGINAS_PDF} páginas de ${totalPaginas}.`;
    }

    if (resultado.limitado) {
      aviso = [
        aviso,
        "O texto foi limitado para proteger o processamento.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    if (precisaOcr) {
      aviso = [
        aviso,
        "O PDF possui pouco ou nenhum texto extraível. Pode ser necessário OCR.",
      ]
        .filter(Boolean)
        .join(" ");
    }

    return {
      sucesso: true,
      nomeArquivo,
      formato: "pdf",
      texto: resultado.texto,
      paginas: totalPaginas,
      precisaOcr,
      aviso,
      erro: null,
    };
  } catch (error) {
    console.error(`Erro ao ler PDF ${nomeArquivo}:`, error);

    return resultadoErro(
      nomeArquivo,
      "Não foi possível extrair o texto do PDF. Verifique se o arquivo está íntegro ou protegido por senha.",
      "pdf"
    );
  } finally {
    if (pdf) {
      try {
        await pdf.cleanup();
      } catch (error) {
        console.warn(
          "Não foi possível liberar os recursos do PDF:",
          error
        );
      }
    }
  }
}

async function lerDocx(
  arquivo: Buffer,
  nomeArquivo: string
): Promise<ResultadoDocumento> {
  try {
    if (
      arquivo.length < 4 ||
      arquivo[0] !== 0x50 ||
      arquivo[1] !== 0x4b
    ) {
      return resultadoErro(
        nomeArquivo,
        "O arquivo não possui uma assinatura válida de DOCX.",
        "docx"
      );
    }

    const extracao = await mammoth.extractRawText({
      buffer: arquivo,
    });

    const textoNormalizado = normalizarTexto(extracao.value);
    const resultado = limitarTexto(textoNormalizado);

    const avisos = [
      ...extracao.messages.map((mensagem) => mensagem.message),
    ];

    if (resultado.limitado) {
      avisos.push("O texto foi limitado para proteger o processamento.");
    }

    if (!resultado.texto) {
      avisos.push("Nenhum texto foi encontrado no documento.");
    }

    return {
      sucesso: true,
      nomeArquivo,
      formato: "docx",
      texto: resultado.texto,
      paginas: null,
      precisaOcr: false,
      aviso: avisos.length > 0 ? avisos.join(" ") : null,
      erro: null,
    };
  } catch (error) {
    console.error(`Erro ao ler DOCX ${nomeArquivo}:`, error);

    return resultadoErro(
      nomeArquivo,
      "Não foi possível extrair o texto do documento Word.",
      "docx"
    );
  }
}

function converterValorCelula(valor: unknown): string {
  if (valor === null || valor === undefined) {
    return "";
  }

  if (valor instanceof Date) {
    return valor.toISOString();
  }

  if (
    typeof valor === "string" ||
    typeof valor === "number" ||
    typeof valor === "boolean"
  ) {
    return String(valor);
  }

  if (typeof valor === "object") {
    const objeto = valor as Record<string, unknown>;

    // Células com texto formatado.
    if (Array.isArray(objeto.richText)) {
      return objeto.richText
        .map((parte) => {
          if (
            parte &&
            typeof parte === "object" &&
            "text" in parte
          ) {
            return String(
              (parte as Record<string, unknown>).text ?? ""
            );
          }

          return "";
        })
        .join("");
    }

    // Células com hiperlink.
    if (typeof objeto.text === "string") {
      return objeto.text;
    }

    // Fórmulas com resultado calculado armazenado.
    if ("result" in objeto) {
      return converterValorCelula(objeto.result);
    }

    // Fórmulas sem resultado armazenado.
    if (typeof objeto.formula === "string") {
      return `Fórmula: ${objeto.formula}`;
    }

    if (typeof objeto.error === "string") {
      return objeto.error;
    }
  }

  return "";
}

async function lerXlsx(
  arquivo: Buffer,
  nomeArquivo: string
): Promise<ResultadoDocumento> {
  try {
    if (
      arquivo.length < 4 ||
      arquivo[0] !== 0x50 ||
      arquivo[1] !== 0x4b
    ) {
      return resultadoErro(
        nomeArquivo,
        "O arquivo não possui uma assinatura válida de XLSX.",
        "xlsx"
      );
    }

    const workbook = new ExcelJS.Workbook();

    await workbook.xlsx.load(arquivo);

    if (workbook.worksheets.length === 0) {
      return resultadoErro(
        nomeArquivo,
        "A planilha não possui abas para leitura.",
        "xlsx"
      );
    }

    const avisos: string[] = [];
    const partesTexto: string[] = [];

    let totalLinhas = 0;
    let totalCelulas = 0;
    let textoLimitado = false;

    const quantidadeAbas = Math.min(
      workbook.worksheets.length,
      LIMITE_ABAS_EXCEL
    );

    if (workbook.worksheets.length > LIMITE_ABAS_EXCEL) {
      avisos.push(
        `Foram lidas somente as primeiras ${LIMITE_ABAS_EXCEL} abas de ${workbook.worksheets.length}.`
      );
    }

    for (
      let indiceAba = 0;
      indiceAba < quantidadeAbas;
      indiceAba++
    ) {
      const planilha = workbook.worksheets[indiceAba];

      partesTexto.push(`\nABA: ${planilha.name}`);

      if (
        totalLinhas >= LIMITE_LINHAS_EXCEL ||
        totalCelulas >= LIMITE_CELULAS_EXCEL
      ) {
        avisos.push(
          "A leitura foi interrompida ao atingir o limite de linhas ou células."
        );
        break;
      }

      planilha.eachRow(
        { includeEmpty: false },
        (linha) => {
          if (
            totalLinhas >= LIMITE_LINHAS_EXCEL ||
            totalCelulas >= LIMITE_CELULAS_EXCEL
          ) {
            return;
          }

          totalLinhas++;

          const valores: string[] = [];

          linha.eachCell(
            { includeEmpty: false },
            (celula) => {
              if (totalCelulas >= LIMITE_CELULAS_EXCEL) {
                return;
              }

              totalCelulas++;

              const valor = converterValorCelula(celula.value);

              if (valor.trim()) {
                valores.push(`${celula.address}: ${valor}`);
              }
            }
          );

          if (valores.length > 0) {
            partesTexto.push(
              `Linha ${linha.number}: ${valores.join(" | ")}`
            );
          }
        }
      );

      if (
        totalLinhas >= LIMITE_LINHAS_EXCEL ||
        totalCelulas >= LIMITE_CELULAS_EXCEL
      ) {
        avisos.push(
          "A leitura foi interrompida ao atingir o limite de linhas ou células."
        );
        break;
      }
    }

    const textoNormalizado = normalizarTexto(
      partesTexto.join("\n")
    );

    const resultado = limitarTexto(textoNormalizado);
    textoLimitado = resultado.limitado;

    if (textoLimitado) {
      avisos.push(
        "O texto da planilha foi limitado para proteger o processamento."
      );
    }

    if (!resultado.texto) {
      return resultadoErro(
        nomeArquivo,
        "Nenhum conteúdo textual foi encontrado na planilha.",
        "xlsx"
      );
    }

    return {
      sucesso: true,
      nomeArquivo,
      formato: "xlsx",
      texto: resultado.texto,
      paginas: null,
      precisaOcr: false,
      aviso: avisos.length > 0 ? avisos.join(" ") : null,
      erro: null,
    };
  } catch (error) {
    console.error(`Erro ao ler XLSX ${nomeArquivo}:`, error);

    return resultadoErro(
      nomeArquivo,
      "Não foi possível ler a planilha. Verifique se o arquivo XLSX está íntegro e não está protegido por senha.",
      "xlsx"
    );
  }
}

export async function extrairTextoDocumento(
  arquivo: Buffer,
  nomeArquivo: string
): Promise<ResultadoDocumento> {
  const extensao = nomeArquivo
    .split(".")
    .pop()
    ?.toLowerCase();

  if (!Buffer.isBuffer(arquivo) || arquivo.length === 0) {
    return resultadoErro(
      nomeArquivo,
      "O arquivo está vazio ou não é um Buffer válido."
    );
  }

  if (arquivo.length > LIMITE_ARQUIVO_BYTES) {
    return resultadoErro(
      nomeArquivo,
      "O arquivo ultrapassa o limite de 15 MB."
    );
  }

  if (extensao === "pdf") {
    return lerPdf(arquivo, nomeArquivo);
  }

  if (extensao === "docx") {
    return lerDocx(arquivo, nomeArquivo);
  }

  if (extensao === "xlsx") {
    return lerXlsx(arquivo, nomeArquivo);
  }

  if (extensao === "doc") {
    return resultadoErro(
      nomeArquivo,
      "O formato DOC antigo ainda não é suportado. Converta o documento para DOCX."
    );
  }

  if (extensao === "xls") {
    return resultadoErro(
      nomeArquivo,
      "O formato XLS antigo ainda não é suportado. Salve a planilha como XLSX."
    );
  }

  return resultadoErro(
    nomeArquivo,
    "Formato não suportado. Utilize PDF, DOCX ou XLSX."
  );
}
