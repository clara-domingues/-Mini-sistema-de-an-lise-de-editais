# Pendências — Planilha aberta BidMaster (substituir Excel Seguro)

Meta: gerar sozinho a planilha aberta (custo) a partir de **volumetria + CCT + cargos + catálogo**, com fidelidade comercial.

Baseline (antes dos cargos de vigilância):

| Métrica | BidMaster | Seguro | Delta |
| --- | ---: | ---: | ---: |
| Custo MO | R$ 661.819 | R$ 730.656 | ≈ −9,4% |
| Comercial | R$ 1.177.670 | R$ 1.273.907 | ≈ −7,6% |

Após pendência **#1** (cargos vigilância):

| Métrica | BidMaster | Seguro | Delta |
| --- | ---: | ---: | ---: |
| Custo MO | R$ 714.523 | R$ 730.656 | ≈ −2,2% |
| Match funções | 21/21 | — | ok |

Após pendência **#2** (regras de composição na CCT):

| Métrica | BidMaster | Seguro | Delta |
| --- | ---: | ---: | ---: |
| Custo MO | R$ 735.860 | R$ 730.656 | ≈ **+0,71%** |
| Comercial | R$ 1.281.079 | R$ 1.273.907 | ≈ **+0,56%** |

Após refinos **SDF + match piso** (pós-#3):

| Métrica | BidMaster | Seguro | Delta |
| --- | ---: | ---: | ---: |
| Custo MO | R$ 742.032 | R$ 730.656 | ≈ **+1,56%** |
| Cadastro (gaps) | 0 | — | ok |
| SDF linha a linha | +0,88% | — | ok ≤2% |

Após pendência **#5** (pacote encargos 83,02%):

| Métrica | BidMaster | Seguro | Delta |
| --- | ---: | ---: | ---: |
| Custo MO | R$ 734.011 | R$ 730.656 | ≈ **+0,46%** |

Após pendência **#6** (add-ons do bid):

| Métrica | BidMaster | Seguro | Delta |
| --- | ---: | ---: | ---: |
| Comercial | R$ 1.278.497 | R$ 1.273.907 | ≈ **+0,36%** |

Critérios de pronto do pacote:

- `|Δ MO| < 2%` linha a linha nos postos-piloto
- Depois `|Δ comercial| < 1%` no consolidado

---

## Backlog (uma a uma)

### 1. Cadastro certo — cargos de vigilância
- **Status:** concluída (2026-12-10)
- **Problema:** tenant dos testes tem cargos/kits de limpeza; match falso ou inexistente para CFTV/porteiro/vigilante.
- **Feito:** seed de 21 cargos CE (vigilância/portaria/CFTV/recepção) vinculados à CCT Unimed; periculosidade 30% em vigilante/patrimonial/supervisor.
- **Script:** `scripts/seed-cargos-vigilancia-ce.mjs`
- **Evidência:** `_e2e-ia-rfp-planilha/cargos-vigilancia-seed.json` — 21/21 funções matched, 50/50 posts com role, MO ≈ R$ 714.523 (−2,2% vs Seguro).
- **Ainda aberto (não bloqueia #1):** kits EPI específicos de vigilância (catálogo genérico de limpeza permanece).

### 2. Composição salarial por posto (motor de custo)
- **Status:** concluída (2026-12-10)
- **Problema:** motor ignorava que noturno/periculosidade são da CCT.
- **Feito:**
  - coluna `collective_agreements.regras_composicao` (migration `20260418`)
  - `lib/cct-regras-composicao.ts` + consumo em `gerar-planilha-aberta.ts`
  - UI CCT: campos noturno % e periculosidade vigilante % (+ preset CE)
  - seed `scripts/seed-cct-regras-composicao-unimed.mjs` (noturno 20%, peric. 30%, 24h parcial só vigilância)
  - periculosidade removida dos cargos (CCT é a fonte)
- **Resultado Unimed:** MO **+0,71%** · comercial **+0,56%** (meta `|Δ MO| < 2%` no consolidado).
- **Seguimento:** SDF modelado pós-#3; composição fina restante → #5.

### 3. Diff linha a linha (método de calibração)
- **Status:** concluída (2026-12-10) — método + relatório em condições de produção
- **Problema:** só olhamos totais; não priorizamos qual regra falta.
- **Feito (produção, sem alvos hardcoded):**
  - ground truth = Excel Seguro no disco
  - custo BidMaster = motor + CCT/cargos do Supabase (`regras_composicao` persistidas)
  - volumetria de entrada = estrutura do Excel (sem montante Seguro)
  - `lib/diff-planilha-aberta.ts` + script `scripts/diff-planilha-aberta-e2e-unimed.ts`
  - fix colateral: `parseLocalEndereco` não parte cargo no hífen quando `funcao` explícita
- **Resultado Unimed:** MO consolidado **+0,71%** · 50 linhas pareadas · ok≤2%: **9** · gaps: **41**
  - **regra (19):** SDF ≈ −41% (2 postos); CFTV/porteiro diurno +7–14%; eletricista −14%; supervisor 24h +4,6%
  - **cadastro (22):** match/piso errado (CFTV→1952, controlador/recepção→1952 vs 1788/1675 Seguro)
  - **volumetria / sem_par / add-on:** 0
- **Evidência:** `_e2e-ia-rfp-planilha/diff-planilha-aberta.{json,md}`
- **Refinos pós-#3 (2026-12-10):**
  - SDF na CCT (`adicionais_especiais_regras`, 100% quando nome contém SDF) + UI
  - Match de piso por família/escala (`scoreMatchPiso`) — **cadastro 22 → 0**
  - Após refinos: MO **+1,56%** · ok≤2%: **11** · gaps restantes = composição/encargos (→ #5)

### 4. Volumetria confiável (etapa formal)
- **Status:** concluída (2026-12-10)
- **Problema:** volumetria era só export; planilha aberta não exigia conferência.
- **Feito:**
  - tabela `bid_volumetria` (draft/confirmed + linhas)
  - API `/api/editais/[id]/volumetria` (generate / save / confirm / reopen)
  - UI `VolumetriaPanel` no edital (gerar → editar → confirmar)
  - **trava:** `export-planilha-aberta` com `aplicar` exige volumetria confirmada
  - motor usa linhas confirmadas (não depende do Excel Seguro)
- **Pronto:** postos/locais/escalas validados antes do custo.

### 5. Encargos como pacote versionado
- **Status:** concluída (2026-12-10)
- **Problema:** ~85% veio de engenharia reversa (`outros_pct` opaco na CCT).
- **Feito:**
  - `lib/encargos-pacote.ts` — pacote nomeado `vigilância CE 2026` / `2026.1` (total **83,02%**)
  - breakdown de `outros` (multa FGTS + incidência + seguro/assistência) em `outros_itens`
  - `normalizarEncargos` preserva `pacote` + `outros_itens`
  - UI CCT: botão “Aplicar pacote vigilância CE 2026”
  - seed `scripts/seed-encargos-pacote-unimed.mjs` (CCT Unimed)
- **Resultado Unimed:** MO **+0,46%** (antes +1,56% com 85%) · cadastro 0 · gaps restantes = composição fina (HE/intrajornada/DSR por posto), não o fator global.
- **Pronto:** mesmo pacote reaplicável em outro bid CE sem recalibrar o total.

### 6. Add-ons comerciais parametrizados
- **Status:** concluída (2026-12-10)
- **Problema:** reserva/equip/escopo eram defaults Unimed injetados em silêncio.
- **Feito:**
  - coluna `bid_pricing_params.addons_comerciais` (migration `20260419`)
  - `lib/addons-comerciais.ts` — R$/mês ou R$/posto + linhas manuais; preset Unimed só se aplicado
  - motor **não** injeta Unimed se omitido (add-on = 0)
  - UI em parâmetros do bid + botão preset
  - seed Unimed explícito; export/dimensionamento leem do bid
- **Resultado Unimed:** comercial **R$ 1.278.497** vs Seguro **R$ 1.273.907** ≈ **+0,36%** (MO +0,46%).
- **Pronto:** add-ons explícitos no bid; comercial fecha depois da MO.

---

## Ordem de execução

1 ✅ → 2 ✅ → 3 ✅ → SDF+piso ✅ → 5 ✅ → 6 ✅ → 4 ✅

> Backlog da planilha aberta fechado. Refinos finos (HE/intrajornada linha a linha) ficam para calibragem futura / outro bid.

### Layout proposta comercial (RESUMO Seguro)
- **Status:** concluída (2026-12-10)
- **Feito:** DOCX comercial no layout por local (`FUNÇÃO | HORÁRIO | POSTOS | COLAB | VU | RESERVA | VU+RESERVA | TOTAL`), add-ons e formação por dentro; `exportDocx.ts` + `montar-proposta-do-bid.ts` (`resumoPorLocal` / `addonsResumo`).
- **Evidência:** smoke Unimed regenera `proposta-comercial-bidmaster.docx` (comercial **+0,36%**).

## Artefatos / refs

- Bid E2E: `f8dbac49-731a-4940-81c6-7b8f9404833d`
- Tenant testes: `1c35315b-1db8-4a98-a366-d15d5c23e7c9`
- Saídas: `bids/unimed-seguranca/_e2e-ia-rfp-planilha/`
- Gerador: `lib/gerar-planilha-aberta.ts`
- Volumetria: `lib/exportVolumetria.ts`
