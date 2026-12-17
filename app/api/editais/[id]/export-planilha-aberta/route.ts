import { NextResponse } from "next/server";
import {
  createServerClient,
  type CookieOptions,
} from "@supabase/ssr";
import { cookies } from "next/headers";
import { getTenantId } from "@/lib/tenant";
import {
  extrairItensSalvos,
  normalizarItem,
} from "@/lib/dimensionamento";
import { carregarInsumosBid } from "@/lib/aplicar-insumos-bid";
import {
  gerarXlsxPlanilhaAberta,
  mesclarPlanilhaAbertaGerada,
  montarPlanilhaAbertaDoBid,
  PLANILHA_ABERTA_LAYOUT_VERSION,
  type CctInsumo,
} from "@/lib/gerar-planilha-aberta";
import {
  FORMACAO_SEGURO_DEFAULT,
  aplicarCamadaComercial,
  calcularPrecoComercialMensal,
} from "@/lib/formacao-comercial";
import { camadaOptsFromAddons } from "@/lib/addons-comerciais";
import {
  itensDeLinhasVolumetria,
  normalizarLinhasVolumetria,
  volumetriaConfirmada,
  type BidVolumetria,
} from "@/lib/bid-volumetria";

export const runtime = "nodejs";

async function createSupabase() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get: (n: string) => cookieStore.get(n)?.value,
        set(n: string, v: string, o: CookieOptions) {
          try {
            cookieStore.set({ name: n, value: v, ...o });
          } catch {
            /* ignore */
          }
        },
        remove(n: string, o: CookieOptions) {
          try {
            cookieStore.set({ name: n, value: "", ...o, maxAge: 0 });
          } catch {
            /* ignore */
          }
        },
      },
    }
  );
}

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, ctx: Ctx) {
  try {
    const { id: bidId } = await ctx.params;
    const supabase = await createSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });
    }
    const tenantId = await getTenantId(supabase);
    if (!tenantId) {
      return NextResponse.json(
        { error: "Empresa não encontrada." },
        { status: 403 }
      );
    }

    let aplicar = false;
    let exigirVolumetria = true;
    let itensBody: unknown = null;
    try {
      const body = await req.json();
      aplicar = body?.aplicar === true;
      // bypass só para scripts/debug explícitos
      if (body?.exigir_volumetria === false) exigirVolumetria = false;
      if (Array.isArray(body?.dimensionamento?.itens)) {
        itensBody = body.dimensionamento.itens;
      }
    } catch {
      /* body opcional */
    }

    const { data: bid } = await supabase
      .from("bids")
      .select("id, title, client_id")
      .eq("id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    if (!bid) {
      return NextResponse.json(
        { error: "Edital não encontrado." },
        { status: 404 }
      );
    }

    let cliente: string | null = null;
    if (bid.client_id) {
      const { data: client } = await supabase
        .from("clients")
        .select("name")
        .eq("id", bid.client_id)
        .maybeSingle();
      cliente = client?.name ?? null;
    }

    let itens = Array.isArray(itensBody)
      ? (itensBody as Parameters<typeof normalizarItem>[0][]).map(
          normalizarItem
        )
      : [];

    if (itens.length === 0) {
      const { data: dim } = await supabase
        .from("edital_dimensionamentos")
        .select("itens, resumo_escopo")
        .eq("edital_id", bidId)
        .eq("tenant_id", tenantId)
        .maybeSingle();
      itens = extrairItensSalvos(dim?.itens).map(normalizarItem);
    }

    const insumos = await carregarInsumosBid(supabase, tenantId, bidId);

    const { data: volRow } = await supabase
      .from("bid_volumetria")
      .select("*")
      .eq("bid_id", bidId)
      .eq("tenant_id", tenantId)
      .maybeSingle();
    const volumetria = volRow
      ? ({
          ...volRow,
          linhas: normalizarLinhasVolumetria(volRow.linhas),
        } as BidVolumetria)
      : null;

    if (aplicar && exigirVolumetria && !volumetriaConfirmada(volumetria)) {
      return NextResponse.json(
        {
          error:
            "Confirme a volumetria antes de gerar a planilha aberta (etapa formal: gerar → editar → confirmar).",
          code: "volumetria_nao_confirmada",
        },
        { status: 422 }
      );
    }

    const linhasVol =
      volumetriaConfirmada(volumetria) && volumetria
        ? volumetria.linhas
        : null;
    if (linhasVol && linhasVol.length > 0) {
      // Motor usa volumetria confirmada; mantém demais itens do dim só para merge de kits/add-ons.
      const volItens = itensDeLinhasVolumetria(linhasVol);
      const outros = itens.filter(
        (i) => String(i.grupo || "").toUpperCase() !== "MAO_DE_OBRA"
      );
      itens = [...volItens, ...outros];
    }

    let cct: CctInsumo | null = null;
    const cctId = insumos.params?.cct_id;
    if (cctId) {
      const { data } = await supabase
        .from("collective_agreements")
        .select("id,name,piso_mensal,encargos,beneficios,notes,regras_composicao")
        .eq("id", cctId)
        .eq("tenant_id", tenantId)
        .maybeSingle();
      cct = data;
    } else {
      const { data } = await supabase
        .from("collective_agreements")
        .select("id,name,piso_mensal,encargos,beneficios,notes,regras_composicao")
        .eq("tenant_id", tenantId)
        .eq("active", true)
        .limit(1)
        .maybeSingle();
      cct = data;
    }

    const input = {
      bidId,
      titulo: bid.title,
      cliente,
      itens,
      insumos,
      cct,
      linhasVolumetria: linhasVol,
    };

    const resultado = montarPlanilhaAbertaDoBid(input);
    if (resultado.posts.length === 0) {
      return NextResponse.json(
        {
          error:
            "Não foi possível montar a planilha aberta. Confirme a volumetria (postos) e a CCT/piso.",
          avisos: resultado.avisos,
        },
        { status: 422 }
      );
    }

    if (aplicar) {
      const mesclados = mesclarPlanilhaAbertaGerada(itens, resultado.itens);
      const comercialOpts = camadaOptsFromAddons(
        insumos.params?.addons_comerciais,
        {
          despesas_adm_pct:
            insumos.params?.despesas_adm_pct ??
            FORMACAO_SEGURO_DEFAULT.despesas_adm_pct,
          impostos_pct:
            insumos.params?.impostos_pct ??
            FORMACAO_SEGURO_DEFAULT.impostos_pct,
          lucro_pct:
            insumos.params?.lucro_pct ?? FORMACAO_SEGURO_DEFAULT.lucro_pct,
          totalPostos: resultado.totalPostos,
        }
      );
      const comercial = aplicarCamadaComercial(mesclados, comercialOpts);
      const formacao = calcularPrecoComercialMensal(
        comercial.itens,
        comercialOpts
      );

      const { error: upErr } = await supabase
        .from("edital_dimensionamentos")
        .upsert(
          {
            edital_id: bidId,
            tenant_id: tenantId,
            itens: comercial.itens,
            valor_total_estimado: formacao.preco_comercial_mensal,
            resumo_escopo:
              `Planilha aberta gerada pelo BidMaster (${PLANILHA_ABERTA_LAYOUT_VERSION}). ` +
              `MO ≈ R$ ${resultado.totalMontante.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}.`,
          },
          { onConflict: "edital_id" }
        );
      if (upErr) {
        console.error("Erro ao aplicar planilha aberta:", upErr);
        return NextResponse.json(
          { error: "Gerou a planilha, mas falhou ao salvar no dimensionamento." },
          { status: 500 }
        );
      }
    }

    const buffer = await gerarXlsxPlanilhaAberta({
      ...input,
      resultado,
    });

    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="planilha_aberta_${bidId}.xlsx"`,
        "X-Planilha-Aberta-Layout": PLANILHA_ABERTA_LAYOUT_VERSION,
        "X-Total-Montante": String(resultado.totalMontante),
        "X-Total-Postos": String(resultado.totalPostos),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("Erro export planilha aberta:", err);
    return NextResponse.json(
      { error: "Erro ao gerar planilha aberta." },
      { status: 500 }
    );
  }
}
