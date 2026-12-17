/**
 * Gera planilha de volumetria do bid calibrado Unimed.
 * npx tsx --env-file=.env.local scripts/gerar-volumetria-e2e-unimed.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  extrairItensSalvos,
  normalizarItem,
} from "../lib/dimensionamento";
import { carregarInsumosBid } from "../lib/aplicar-insumos-bid";
import {
  gerarXlsxVolumetria,
  montarLinhasVolumetria,
  totaisVolumetria,
  VOLUMETRIA_LAYOUT_VERSION,
} from "../lib/exportVolumetria";

const OUT = path.resolve(
  "docs/seguro-agente/bids/unimed-seguranca/_e2e-ia-rfp-planilha"
);
const TENANT_ID = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const cmp = JSON.parse(
  fs.readFileSync(path.join(OUT, "comparacao-comercial.json"), "utf8")
) as { bid_id: string };

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);

async function main() {
  const bidId = cmp.bid_id;
  const { data: bid } = await supabase
    .from("bids")
    .select("id, title")
    .eq("id", bidId)
    .single();
  const { data: dim } = await supabase
    .from("edital_dimensionamentos")
    .select("itens")
    .eq("edital_id", bidId)
    .maybeSingle();

  const itens = extrairItensSalvos(dim?.itens).map(normalizarItem);
  const insumos = await carregarInsumosBid(supabase, TENANT_ID, bidId);
  const input = {
    bidId,
    titulo: bid?.title ?? null,
    cliente: "Unimed Fortaleza",
    uf: insumos.params?.uf ?? "CE",
    itens,
    params: insumos.params,
  };

  const linhas = montarLinhasVolumetria(input);
  const totais = totaisVolumetria(linhas);
  const buf = await gerarXlsxVolumetria(input);

  const xlsxPath = path.join(OUT, "volumetria-bidmaster.xlsx");
  fs.writeFileSync(xlsxPath, buf);

  const meta = {
    layout: VOLUMETRIA_LAYOUT_VERSION,
    bid_id: bidId,
    arquivo: "volumetria-bidmaster.xlsx",
    ...totais,
    amostra: linhas.slice(0, 8).map((l) => ({
      funcao: l.funcao,
      local: l.local,
      escala: l.escala,
      qtd: l.quantidade_postos,
    })),
  };
  fs.writeFileSync(
    path.join(OUT, "volumetria-meta.json"),
    JSON.stringify(meta, null, 2),
    "utf8"
  );
  console.log(JSON.stringify(meta, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
