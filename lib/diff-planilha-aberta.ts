/**
 * Diff linha a linha: planilha aberta Seguro (arquivo) × BidMaster (motor CCT).
 * Sem alvos numéricos hardcoded — o ground truth vem do Excel Seguro.
 */
import type { PostoPlanilhaAberta } from "@/lib/parse-planilha-aberta";
import type { PostoPlanilhaGerado } from "@/lib/gerar-planilha-aberta";
import { arredondarMoeda } from "@/lib/dimensionamento";

export type ClasseGap =
  | "ok"
  | "cadastro"
  | "regra"
  | "volumetria"
  | "sem_par"
  | "add-on";

export type LinhaDiffPlanilhaAberta = {
  chave: string;
  cargo: string;
  local: string;
  escala: string;
  qtd_seguro: number | null;
  qtd_bidmaster: number | null;
  efetivo_seguro: number | null;
  efetivo_bidmaster: number | null;
  base_seguro: number | null;
  base_bidmaster: number | null;
  montante_posto_seguro: number | null;
  montante_posto_bidmaster: number | null;
  total_linha_seguro: number | null;
  total_linha_bidmaster: number | null;
  delta_montante_posto: number | null;
  delta_pct: number | null;
  classe: ClasseGap;
  motivo: string;
};

function norm(s: string) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function chavePosto(p: {
  cargo: string;
  local: string;
  escala: string;
  qtdPostos: number;
}): string {
  return [norm(p.cargo), norm(p.local), norm(p.escala), String(p.qtdPostos)].join(
    "|"
  );
}

function classificarGap(opts: {
  temSeguro: boolean;
  temBm: boolean;
  deltaPct: number | null;
  baseSeguro: number | null;
  baseBm: number | null;
  efetivoSeguro: number | null;
  efetivoBm: number | null;
  cargo: string;
}): { classe: ClasseGap; motivo: string } {
  if (!opts.temSeguro) {
    return { classe: "sem_par", motivo: "Só no BidMaster (sem linha Seguro)." };
  }
  if (!opts.temBm) {
    return {
      classe: "volumetria",
      motivo: "Só na Seguro (BidMaster não gerou o posto).",
    };
  }

  const abs = Math.abs(opts.deltaPct ?? 0);
  if (abs <= 2) {
    return { classe: "ok", motivo: "|Δ| ≤ 2%." };
  }

  const baseDiff =
    opts.baseSeguro != null &&
    opts.baseBm != null &&
    Math.abs(opts.baseSeguro - opts.baseBm) > 1;

  const efetivoDiff =
    opts.efetivoSeguro != null &&
    opts.efetivoBm != null &&
    opts.efetivoSeguro !== opts.efetivoBm;

  if (efetivoDiff) {
    return {
      classe: "volumetria",
      motivo: `Efetivo diverge (Seguro ${opts.efetivoSeguro} vs BM ${opts.efetivoBm}).`,
    };
  }
  if (baseDiff) {
    return {
      classe: "cadastro",
      motivo: `Piso/base diverge (Seguro ${opts.baseSeguro} vs BM ${opts.baseBm}).`,
    };
  }

  const nome = norm(opts.cargo);
  if (/SDF|GRATIFIC|ADICIONAL|COORDEN|PREPOSTO|TST/.test(nome)) {
    return {
      classe: "regra",
      motivo: "Possível adicional/SDF não modelado na CCT.",
    };
  }

  return {
    classe: "regra",
    motivo: "Mesma base/efetivo, montante diverge — composição/encargos/adicional.",
  };
}

export function diffPlanilhaAbertaLinhaALinha(opts: {
  seguro: PostoPlanilhaAberta[];
  bidmaster: PostoPlanilhaGerado[];
  toleranciaPct?: number;
}): {
  linhas: LinhaDiffPlanilhaAberta[];
  totais: {
    montante_seguro: number;
    montante_bidmaster: number;
    delta: number;
    delta_pct: number | null;
    linhas_ok: number;
    linhas_gap: number;
    por_classe: Record<ClasseGap, number>;
  };
} {
  const mapS = new Map<string, PostoPlanilhaAberta>();
  const mapB = new Map<string, PostoPlanilhaGerado>();

  for (const p of opts.seguro) {
    const k = chavePosto(p);
    // se chave colidir, soma qtds? preferir primeira + índice
    if (!mapS.has(k)) mapS.set(k, p);
    else {
      // desambiguar com endereço implícito via append seq
      let i = 2;
      let kk = `${k}#${i}`;
      while (mapS.has(kk)) {
        i++;
        kk = `${k}#${i}`;
      }
      mapS.set(kk, p);
    }
  }
  for (const p of opts.bidmaster) {
    const k = chavePosto({
      cargo: p.cargo,
      local: p.local,
      escala: p.escala,
      qtdPostos: p.qtdPostos,
    });
    if (!mapB.has(k)) mapB.set(k, p);
    else {
      let i = 2;
      let kk = `${k}#${i}`;
      while (mapB.has(kk)) {
        i++;
        kk = `${k}#${i}`;
      }
      mapB.set(kk, p);
    }
  }

  // Matching: chave exata; residual por cargo|escala|qtd (local normalizado).
  const usadosB = new Set<string>();
  const linhas: LinhaDiffPlanilhaAberta[] = [];

  function chaveFrouxa(p: {
    cargo: string;
    local: string;
    escala: string;
    qtdPostos: number;
  }) {
    // remove prefixo de escala colado no local (artefato de parse antigo)
    let local = norm(p.local);
    const esc = norm(p.escala);
    if (esc && local.startsWith(`${esc} `)) {
      local = local.slice(esc.length).replace(/^[—–-]\s*/, "").trim();
    }
    return [norm(p.cargo), local, esc, String(p.qtdPostos)].join("|");
  }

  const keysS = [...mapS.keys()];
  const keysB = [...mapB.keys()];

  function pushLinha(
    chave: string,
    s: PostoPlanilhaAberta | null,
    b: PostoPlanilhaGerado | null
  ) {
    const montS =
      s?.custoMensalPorPosto != null
        ? s.custoMensalPorPosto
        : s?.montante != null
          ? s.montante
          : null;
    const montB = b?.custoMensalPorPosto ?? b?.montante ?? null;
    const qtdS = s?.qtdPostos ?? null;
    const qtdB = b?.qtdPostos ?? null;
    const totS =
      montS != null && qtdS != null ? arredondarMoeda(montS * qtdS) : null;
    const totB =
      montB != null && qtdB != null ? arredondarMoeda(montB * qtdB) : null;
    const deltaPosto =
      montS != null && montB != null ? arredondarMoeda(montB - montS) : null;
    const deltaPct =
      montS != null && montB != null && montS !== 0
        ? Math.round(((montB - montS) / montS) * 10000) / 100
        : null;

    const { classe, motivo } = classificarGap({
      temSeguro: !!s,
      temBm: !!b,
      deltaPct,
      baseSeguro: s?.salarioBase ?? null,
      baseBm: b?.salarioBase ?? null,
      efetivoSeguro: s?.efetivoPorPosto ?? null,
      efetivoBm: b?.efetivoPorPosto ?? null,
      cargo: s?.cargo || b?.cargo || "",
    });

    linhas.push({
      chave,
      cargo: s?.cargo || b?.cargo || "",
      local: s?.local || b?.local || "",
      escala: s?.escala || b?.escala || "",
      qtd_seguro: qtdS,
      qtd_bidmaster: qtdB,
      efetivo_seguro: s?.efetivoPorPosto ?? null,
      efetivo_bidmaster: b?.efetivoPorPosto ?? null,
      base_seguro: s?.salarioBase ?? null,
      base_bidmaster: b?.salarioBase ?? null,
      montante_posto_seguro: montS,
      montante_posto_bidmaster: montB,
      total_linha_seguro: totS,
      total_linha_bidmaster: totB,
      delta_montante_posto: deltaPosto,
      delta_pct: deltaPct,
      classe,
      motivo,
    });
  }

  for (const chave of keysS.sort()) {
    let bKey = mapB.has(chave) ? chave : null;
    if (!bKey) {
      const s = mapS.get(chave)!;
      const frouxa = chaveFrouxa(s);
      bKey =
        keysB.find(
          (kb) => !usadosB.has(kb) && chaveFrouxa(mapB.get(kb)!) === frouxa
        ) ?? null;
    }
    const s = mapS.get(chave) ?? null;
    const b = bKey ? mapB.get(bKey) ?? null : null;
    if (bKey) usadosB.add(bKey);
    pushLinha(chave, s, b);
  }

  for (const chave of keysB.sort()) {
    if (usadosB.has(chave)) continue;
    pushLinha(chave, null, mapB.get(chave) ?? null);
  }

  const montante_seguro = arredondarMoeda(
    opts.seguro.reduce(
      (acc, p) => acc + (p.custoMensalPorPosto || p.montante || 0) * p.qtdPostos,
      0
    )
  );
  const montante_bidmaster = arredondarMoeda(
    opts.bidmaster.reduce((acc, p) => acc + p.montante * p.qtdPostos, 0)
  );
  const delta = arredondarMoeda(montante_bidmaster - montante_seguro);
  const delta_pct =
    montante_seguro !== 0
      ? Math.round((delta / montante_seguro) * 10000) / 100
      : null;

  const por_classe: Record<ClasseGap, number> = {
    ok: 0,
    cadastro: 0,
    regra: 0,
    volumetria: 0,
    sem_par: 0,
    "add-on": 0,
  };
  for (const l of linhas) por_classe[l.classe]++;

  return {
    linhas,
    totais: {
      montante_seguro,
      montante_bidmaster,
      delta,
      delta_pct,
      linhas_ok: por_classe.ok,
      linhas_gap: linhas.length - por_classe.ok,
      por_classe,
    },
  };
}

/** Converte postos Seguro em itens só de volumetria (sem preço Seguro). */
export function volumetriaItensDePostosSeguro(
  posts: PostoPlanilhaAberta[]
): import("@/lib/dimensionamento").ItemUniversal[] {
  return posts.map((p, i) => ({
    id: `vol-seguro-${i + 1}`,
    item: p.local ? `${p.cargo} — ${p.local}` : p.cargo,
    nome: p.local ? `${p.cargo} — ${p.local}` : p.cargo,
    grupo: "MAO_DE_OBRA" as const,
    unidade: "posto",
    quantidade: p.qtdPostos,
    preco_unitario: null,
    preco_unitario_estimado: null,
    periodicidade: "MENSAL" as const,
    funcao: p.cargo,
    origem: "edital" as const,
    requer_validacao: true,
    observacoes: [
      p.escala ? `Escala ${p.escala}` : null,
      p.efetivoPorPosto != null ? `Efetivo/posto ${p.efetivoPorPosto}` : null,
      "Volumetria estrutural (sem custo Seguro)",
    ]
      .filter(Boolean)
      .join(" · "),
    trecho_origem: [p.local, p.endereco].filter(Boolean).join(" | ") || null,
  }));
}
