/**
 * Pendência #3 — diff linha a linha em condições de produção:
 * - Ground truth: Excel Seguro real (arquivo)
 * - BidMaster: motor CCT/cargos do banco (sem alvos/regras hardcoded no teste)
 * - Volumetria de entrada: estrutura do Excel (qtd/local/escala/efetivo), SEM montante Seguro
 *
 * npx tsx --env-file=.env.local scripts/diff-planilha-aberta-e2e-unimed.ts
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { parsePlanilhaAbertaBuffer } from "../lib/parse-planilha-aberta";
import { carregarInsumosBid } from "../lib/aplicar-insumos-bid";
import { montarPlanilhaAbertaDoBid } from "../lib/gerar-planilha-aberta";
import {
  diffPlanilhaAbertaLinhaALinha,
  volumetriaItensDePostosSeguro,
} from "../lib/diff-planilha-aberta";

const ROOT = path.resolve("docs/seguro-agente/bids/unimed-seguranca");
const OUT = path.join(ROOT, "_e2e-ia-rfp-planilha");
const SEGURO_XLSX = path.join(
  ROOT,
  "PLANILHA ABERTA",
  "PLANILHA UNIMED ABERTA FINAL - 18.09.xlsx"
);
const TENANT_ID = "1c35315b-1db8-4a98-a366-d15d5c23e7c9";
const BID_ID = "f8dbac49-731a-4940-81c6-7b8f9404833d";

function lixoSeguro(cargo: string) {
  const c = cargo.trim();
  if (!c) return true;
  if (/^equipamentos?\s+e\s+treinamentos?$/i.test(c)) return true;
  if (/^\d+$/.test(c)) return true;
  return false;
}

async function main() {
  if (!fs.existsSync(SEGURO_XLSX)) {
    throw new Error(`Arquivo Seguro não encontrado: ${SEGURO_XLSX}`);
  }

  const buffer = fs.readFileSync(SEGURO_XLSX);
  const parsed = await parsePlanilhaAbertaBuffer(
    buffer,
    path.basename(SEGURO_XLSX)
  );
  if (!parsed.ok) {
    throw new Error(`Falha ao parsear Seguro: ${parsed.avisos.join("; ")}`);
  }

  const seguroPosts = parsed.posts.filter((p) => !lixoSeguro(p.cargo));

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  );

  const insumos = await carregarInsumosBid(supabase, TENANT_ID, BID_ID);
  if (!insumos.params) {
    throw new Error(
      "bid_pricing_params ausente — ambiente não está em condição de produção para o bid E2E."
    );
  }
  if (!insumos.params.cct_id) {
    throw new Error("Bid sem cct_id confirmado.");
  }

  const { data: cct, error: cctErr } = await supabase
    .from("collective_agreements")
    .select("id,name,piso_mensal,encargos,beneficios,notes,regras_composicao")
    .eq("id", insumos.params.cct_id)
    .eq("tenant_id", TENANT_ID)
    .maybeSingle();
  if (cctErr || !cct) {
    throw new Error(`CCT do bid não carregou: ${cctErr?.message || "null"}`);
  }
  if (
    !cct.regras_composicao ||
    (typeof cct.regras_composicao === "object" &&
      Object.keys(cct.regras_composicao as object).length === 0)
  ) {
    throw new Error(
      "CCT sem regras_composicao no banco — teste exige regras persistidas (não preset no script)."
    );
  }

  // Entrada de produção: só volumetria (sem custo Seguro).
  const itensVol = volumetriaItensDePostosSeguro(seguroPosts);
  const gerado = montarPlanilhaAbertaDoBid({
    bidId: BID_ID,
    titulo: "E2E diff produção",
    cliente: "Unimed Fortaleza",
    itens: itensVol,
    insumos,
    cct,
  });

  const diff = diffPlanilhaAbertaLinhaALinha({
    seguro: seguroPosts,
    bidmaster: gerado.posts,
  });

  const piores = [...diff.linhas]
    .filter((l) => l.classe !== "ok")
    .sort((a, b) => {
      const aa = a.delta_pct == null ? -1 : Math.abs(a.delta_pct);
      const bb = b.delta_pct == null ? -1 : Math.abs(b.delta_pct);
      return bb - aa;
    })
    .slice(0, 20);

  const report = {
    modo: "producao",
    premissas: [
      "Ground truth = Excel Seguro no disco",
      "Custo BidMaster = motor + CCT/cargos do Supabase",
      "Volumetria = estrutura do Excel (sem montante/preço Seguro)",
      "Sem alvos numéricos hardcoded no script",
    ],
    fontes: {
      seguro_xlsx: path.relative(process.cwd(), SEGURO_XLSX).replace(/\\/g, "/"),
      aba_seguro: parsed.sheetName,
      bid_id: BID_ID,
      cct_id: cct.id,
      cct_name: cct.name,
      regras_composicao_keys: Object.keys(
        cct.regras_composicao as Record<string, unknown>
      ),
    },
    totais: diff.totais,
    avisos_motor: gerado.avisos,
    piores_gaps: piores,
    linhas: diff.linhas,
  };

  fs.mkdirSync(OUT, { recursive: true });
  const outJson = path.join(OUT, "diff-planilha-aberta.json");
  fs.writeFileSync(outJson, JSON.stringify(report, null, 2), "utf8");

  const md = [
    "# Diff planilha aberta — Unimed (condições de produção)",
    "",
    `- Seguro: \`${path.basename(SEGURO_XLSX)}\` / aba \`${parsed.sheetName}\``,
    `- CCT: **${cct.name}** (\`${cct.id}\`)`,
    `- MO Seguro: **R$ ${diff.totais.montante_seguro.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}**`,
    `- MO BidMaster: **R$ ${diff.totais.montante_bidmaster.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}**`,
    `- Delta: **R$ ${diff.totais.delta.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}** (${diff.totais.delta_pct}%)`,
    `- Linhas ok (≤2%): **${diff.totais.linhas_ok}** · gaps: **${diff.totais.linhas_gap}**`,
    "",
    "## Por classe",
    "",
    ...Object.entries(diff.totais.por_classe).map(
      ([k, v]) => `- **${k}**: ${v}`
    ),
    "",
    "## Maiores gaps",
    "",
    "| Cargo | Local | Δ% | Classe | Motivo |",
    "| --- | --- | ---: | --- | --- |",
    ...piores.map(
      (l) =>
        `| ${l.cargo} | ${l.local} | ${l.delta_pct ?? "—"} | ${l.classe} | ${l.motivo} |`
    ),
    "",
  ].join("\n");

  fs.writeFileSync(path.join(OUT, "diff-planilha-aberta.md"), md, "utf8");

  console.log(
    JSON.stringify(
      {
        ok: true,
        out_json: path.relative(process.cwd(), outJson).replace(/\\/g, "/"),
        totais: diff.totais,
        piores: piores.slice(0, 8).map((l) => ({
          cargo: l.cargo,
          local: l.local,
          delta_pct: l.delta_pct,
          classe: l.classe,
          motivo: l.motivo,
        })),
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
