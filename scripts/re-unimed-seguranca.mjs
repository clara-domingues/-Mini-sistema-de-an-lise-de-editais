/**
 * Engenharia reversa do dossiê Unimed Segurança (planilhas prontas Seguro).
 * Extrai sheets/headers/linhas úteis para ground truth do teste BidMaster.
 */
import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(
  "docs/seguro-agente/bids/unimed-seguranca"
);
const OUT_DIR = path.resolve("docs/seguro-agente/bids/unimed-seguranca/_ground-truth");

const FILES = [
  "PLANILHA ABERTA/PLANILHA UNIMED ABERTA FINAL - 18.09.xlsx",
  "PROPOSTAS/RESUMO - FINAL.xlsx",
  "PROPOSTAS/RESUMO - 1.xlsx",
  "PROPOSTAS/RESUMO - 2.xlsx",
];

function cellText(v) {
  if (v == null) return "";
  if (typeof v === "object") {
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if (v.text) return String(v.text);
    if (v.result != null) return String(v.result);
    if (v.formula != null) return `=${v.formula}`;
  }
  return String(v);
}

function sheetToMatrix(ws, maxRows = 120, maxCols = 20) {
  const rows = [];
  const rowCount = Math.min(ws.rowCount || maxRows, maxRows);
  for (let r = 1; r <= rowCount; r++) {
    const row = ws.getRow(r);
    const vals = [];
    let empty = true;
    for (let c = 1; c <= maxCols; c++) {
      const t = cellText(row.getCell(c).value).trim();
      vals.push(t);
      if (t) empty = false;
    }
    if (!empty) rows.push({ r, vals });
  }
  return rows;
}

function looksLikeMoney(s) {
  return /R\$|\d+[.,]\d{2}/.test(s) || (!Number.isNaN(Number(s)) && Number(s) > 50);
}

function extractCandidatePosts(rows) {
  const posts = [];
  for (const { r, vals } of rows) {
    const joined = vals.join(" | ");
    const funcHit = vals.find((v) =>
      /vigilante|porteiro|recepcionista|cftv|controlador|supervisor|eletricista/i.test(
        v
      )
    );
    if (!funcHit) continue;
    const nums = vals
      .map((v) => v.replace(/\./g, "").replace(",", "."))
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n) && n > 0);
    posts.push({
      row: r,
      funcao: funcHit,
      linha: joined.slice(0, 240),
      numeros: nums.slice(0, 8),
    });
  }
  return posts;
}

async function inspectFile(rel) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) return { rel, error: "missing" };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(full);
  const sheets = [];
  for (const ws of wb.worksheets) {
    const rows = sheetToMatrix(ws);
    sheets.push({
      name: ws.name,
      rowCount: ws.rowCount,
      sample: rows.slice(0, 40),
      postCandidates: extractCandidatePosts(rows).slice(0, 80),
      moneyRows: rows
        .filter((x) => x.vals.some(looksLikeMoney))
        .slice(0, 40)
        .map((x) => ({ r: x.r, vals: x.vals.filter(Boolean).slice(0, 12) })),
    });
  }
  return { rel, sheets };
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const report = [];
for (const f of FILES) {
  console.log(">>", f);
  report.push(await inspectFile(f));
}
const outJson = path.join(OUT_DIR, "reverse-engenharia.json");
fs.writeFileSync(outJson, JSON.stringify(report, null, 2), "utf8");
console.log("Wrote", outJson);

// Compact summary for humans
const summary = report.map((file) => ({
  file: file.rel,
  sheets: (file.sheets || []).map((s) => ({
    name: s.name,
    posts: s.postCandidates?.length || 0,
    firstPosts: (s.postCandidates || []).slice(0, 15).map((p) => ({
      funcao: p.funcao,
      numeros: p.numeros,
      linha: p.linha,
    })),
    moneyHint: (s.moneyRows || []).slice(0, 10),
  })),
}));
fs.writeFileSync(
  path.join(OUT_DIR, "resumo-humano.json"),
  JSON.stringify(summary, null, 2),
  "utf8"
);
console.log("Wrote resumo-humano.json");
