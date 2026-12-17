
import { NextResponse } from "next/server";
import ExcelJS from "exceljs";
import {
  createServerClient,
  type CookieOptions,
} from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";

export const runtime = "nodejs";

type Item = {
  id?: string;
  item?: string;
  nome?: string;
  grupo?: string;
  tipo?: string;
  unidade?: string;
  quantidade?: number;
  quantidade_padrao?: number;
  preco_unitario?: number;
  preco_unitario_estimado?: number;
  subtotal?: number;
  custo_mensal?: number;
  periodicidade?: string;
  depreciacao_meses?: number;
  justificativa?: string;
  origem?: string;
  requer_validacao?: boolean;
  funcao?: string;
};

type Bloco = {
  role_id?: string;
  nome?: string;
  escala?: string | null;
  insalubridade_pct?: number;
  periculosidade_pct?: number;
  linhas?: Array<{
    name?: string;
    tipo?: string;
    quantidade_padrao?: number;
    valor_unit?: number;
    depreciacao_meses?: number;
    preco_override?: number | null;
  }>;
};

type Dimensionamento = {
  resumo_escopo?: string;
  premissas?: string[];
  itens?: Item[];
  funcoes?: Bloco[];
  valor_total_estimado?: number;
};

function numero(valor: unknown): number {
  const resultado = Number(valor ?? 0);
  return Number.isFinite(resultado) ? resultado : 0;
}

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();

    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          get(name: string) {
            return cookieStore.get(name)?.value;
          },
          set(name: string, value: string, options: CookieOptions) {
            try {
              cookieStore.set({ name, value, ...options });
            } catch {}
          },
          remove(name: string, options: CookieOptions) {
            try {
              cookieStore.set({
                name,
                value: "",
                ...options,
                maxAge: 0,
              });
            } catch {}
          },
        },
      }
    );

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { success: false, error: "Sessão inválida ou expirada." },
        { status: 401 }
      );
    }

    const tenantId = await getTenantId(supabase);

    if (!tenantId) {
      return NextResponse.json(
        { success: false, error: "Empresa não identificada." },
        { status: 403 }
      );
    }

    const body = await req.json();

    const editalId =
      typeof body.editalId === "string" ? body.editalId.trim() : "";

    const dimensionamento = body.dimensionamento as
      | Dimensionamento
      | undefined;

    if (!editalId || !dimensionamento) {
      return NextResponse.json(
        {
          success: false,
          error: "Informe o edital e os dados do dimensionamento.",
        },
        { status: 400 }
      );
    }

    const { data: edital, error: editalError } = await supabase
      .from("bids")
      .select("id, title")
      .eq("id", editalId)
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (editalError || !edital) {
      return NextResponse.json(
        {
          success: false,
          error: "Edital não encontrado ou sem permissão.",
        },
        { status: 404 }
      );
    }

    const itens = Array.isArray(dimensionamento.itens)
      ? dimensionamento.itens
      : [];

    const linhasItens = itens.map((item) => {
      const quantidade = numero(
        item.quantidade ?? item.quantidade_padrao
      );

      const preco = numero(
        item.preco_unitario_estimado ?? item.preco_unitario
      );

      return {
        Grupo: item.grupo ?? item.tipo ?? "OUTROS",
        Item: item.item ?? item.nome ?? "Sem descrição",
        Função: item.funcao ?? "",
        Unidade: item.unidade ?? "UN",
        Quantidade: quantidade,
        "Preço unitário": preco,
        Subtotal: numero(item.subtotal ?? quantidade * preco),
        "Custo mensal": numero(item.custo_mensal),
        Periodicidade: item.periodicidade ?? "MENSAL",
        "Depreciação (meses)": numero(item.depreciacao_meses),
        Origem: item.origem ?? "",
        "Requer validação": item.requer_validacao ? "SIM" : "NÃO",
        Justificativa: item.justificativa ?? "",
      };
    });

    const linhasFuncoes = (
      Array.isArray(dimensionamento.funcoes)
        ? dimensionamento.funcoes
        : []
    ).map((funcao) => ({
      Função: funcao.nome ?? "",
      Escala: funcao.escala ?? "",
      "Insalubridade (%)": numero(funcao.insalubridade_pct),
      "Periculosidade (%)": numero(funcao.periculosidade_pct),
      "Quantidade de itens": Array.isArray(funcao.linhas)
        ? funcao.linhas.length
        : 0,
    }));

    const dadosGerais = [
      { Campo: "Edital", Informação: edital.title ?? "" },
      {
        Campo: "Resumo do escopo",
        Informação: dimensionamento.resumo_escopo ?? "",
      },
      {
        Campo: "Valor total estimado",
        Informação: numero(dimensionamento.valor_total_estimado),
      },
      { Campo: "Total de itens", Informação: itens.length },
      {
        Campo: "Itens pendentes de validação",
        Informação: itens.filter((item) => item.requer_validacao).length,
      },
    ];

    const workbook = new ExcelJS.Workbook();

    workbook.creator = "BidMaster AI";
    workbook.created = new Date();
    workbook.modified = new Date();

    // Aba: Dados Gerais
    const sheetDados = workbook.addWorksheet("Dados Gerais");

    sheetDados.columns = [
      { header: "Campo", key: "Campo", width: 32 },
      { header: "Informação", key: "Informação", width: 65 },
    ];

    sheetDados.addRows(dadosGerais);

    // Aba: Itens
    const sheetItens = workbook.addWorksheet("Itens");

    const colunasItens = [
      { header: "Grupo", key: "Grupo", width: 22 },
      { header: "Item", key: "Item", width: 40 },
      { header: "Função", key: "Função", width: 25 },
      { header: "Unidade", key: "Unidade", width: 14 },
      { header: "Quantidade", key: "Quantidade", width: 15 },
      { header: "Preço unitário", key: "Preço unitário", width: 18 },
      { header: "Subtotal", key: "Subtotal", width: 18 },
      { header: "Custo mensal", key: "Custo mensal", width: 18 },
      { header: "Periodicidade", key: "Periodicidade", width: 18 },
      {
        header: "Depreciação (meses)",
        key: "Depreciação (meses)",
        width: 22,
      },
      { header: "Origem", key: "Origem", width: 25 },
      {
        header: "Requer validação",
        key: "Requer validação",
        width: 20,
      },
      { header: "Justificativa", key: "Justificativa", width: 45 },
    ];

    sheetItens.columns = colunasItens;
    sheetItens.addRows(linhasItens);

    // Aba: Funções
    const sheetFuncoes = workbook.addWorksheet("Funções");

    sheetFuncoes.columns = [
      { header: "Função", key: "Função", width: 35 },
      { header: "Escala", key: "Escala", width: 20 },
      {
        header: "Insalubridade (%)",
        key: "Insalubridade (%)",
        width: 22,
      },
      {
        header: "Periculosidade (%)",
        key: "Periculosidade (%)",
        width: 22,
      },
      {
        header: "Quantidade de itens",
        key: "Quantidade de itens",
        width: 22,
      },
    ];

    sheetFuncoes.addRows(linhasFuncoes);

    // Aba: Premissas
    const sheetPremissas = workbook.addWorksheet("Premissas");

    sheetPremissas.columns = [
      { width: 90 },
    ];

    sheetPremissas.addRow(["PREMISSAS DO DIMENSIONAMENTO"]);

    const premissas = Array.isArray(dimensionamento.premissas)
      ? dimensionamento.premissas
      : [];

    for (const premissa of premissas) {
      sheetPremissas.addRow([premissa]);
    }

    // Formatação dos cabeçalhos
    for (const sheet of [
      sheetDados,
      sheetItens,
      sheetFuncoes,
    ]) {
      const header = sheet.getRow(1);

      header.font = {
        bold: true,
        color: { argb: "FFFFFFFF" },
      };

      header.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF5B3A29" },
      };

      header.alignment = {
        vertical: "middle",
        wrapText: true,
      };

      sheet.views = [{ state: "frozen", ySplit: 1 }];
      sheet.autoFilter = {
        from: "A1",
        to: `${sheet.getColumn(sheet.columnCount).letter}1`,
      };
    }

    sheetPremissas.getRow(1).font = { bold: true, size: 14 };

    const excelBuffer = await workbook.xlsx.writeBuffer();

    const nomeArquivo = `dimensionamento-${editalId}.xlsx`;

    return new Response(new Uint8Array(excelBuffer), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${nomeArquivo}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Erro ao exportar dimensionamento:", error);

    return NextResponse.json(
      {
        success: false,
        error: "Não foi possível gerar a planilha Excel.",
      },
      { status: 500 }
    );
  }
}
