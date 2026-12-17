"use client";

import type { RascunhoProposta } from "@/lib/montar-proposta-do-bid";

function brl(val: number | null | undefined) {
  if (val == null || !Number.isFinite(val)) return "—";
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(val);
}

type Props = {
  rascunho: RascunhoProposta;
};

/** Quadro RESUMO Seguro (HTML / impressão), espelhando o DOCX comercial. */
export default function PropostaResumoHtml({ rascunho }: Props) {
  const locais = rascunho.resumoPorLocal ?? [];
  const addons = rascunho.addonsResumo ?? [];
  const formacao = rascunho.formacao;

  if (locais.length === 0 && addons.length === 0) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        Quadro RESUMO ainda sem postos — confirme a volumetria e gere a planilha
        aberta para preencher esta proposta.
      </p>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-lg font-extrabold uppercase tracking-wide text-[#1F4E79]">
          Resumo — Segurança patrimonial
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Layout Seguro: valor unitário comercial por posto, com reserva técnica
          e prepostos rateados.
        </p>
      </div>

      {locais.map((grupo) => (
        <section key={grupo.local} className="space-y-2">
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#1F4E79]">
            {grupo.local}
          </h3>
          {grupo.endereco ? (
            <p className="text-[11px] text-slate-600">
              <span className="font-bold">ENDEREÇO:</span> {grupo.endereco}
            </p>
          ) : null}

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="min-w-[920px] w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[#1F4E79] text-white">
                  <th className="px-2 py-2 text-left font-bold">FUNÇÃO</th>
                  <th className="px-2 py-2 text-left font-bold">HORÁRIO</th>
                  <th className="px-2 py-2 text-center font-bold">POSTOS</th>
                  <th className="px-2 py-2 text-center font-bold">COLAB</th>
                  <th className="px-2 py-2 text-right font-bold">
                    VALOR UNITÁRIO
                  </th>
                  <th className="px-2 py-2 text-right font-bold">
                    RESERVA TÉCNICA E PREPOSTOS
                  </th>
                  <th className="px-2 py-2 text-right font-bold">VU + RESERVA</th>
                  <th className="px-2 py-2 text-right font-bold">VALOR TOTAL</th>
                </tr>
              </thead>
              <tbody>
                {grupo.linhas.map((l, idx) => (
                  <tr
                    key={`${l.funcao}-${l.escala}-${idx}`}
                    className={
                      idx % 2 === 0 ? "bg-white" : "bg-slate-50"
                    }
                  >
                    <td className="border-t border-slate-200 px-2 py-1.5 font-medium text-slate-900">
                      {l.funcao || l.descricao}
                    </td>
                    <td className="border-t border-slate-200 px-2 py-1.5 text-slate-700">
                      {l.escala || "—"}
                    </td>
                    <td className="border-t border-slate-200 px-2 py-1.5 text-center tabular-nums">
                      {l.quantidade ?? "—"}
                    </td>
                    <td className="border-t border-slate-200 px-2 py-1.5 text-center tabular-nums">
                      {l.efetivo ?? "—"}
                    </td>
                    <td className="border-t border-slate-200 px-2 py-1.5 text-right tabular-nums">
                      {brl(l.valorUnitario)}
                    </td>
                    <td className="border-t border-slate-200 px-2 py-1.5 text-right tabular-nums">
                      {brl(l.reservaPorPosto)}
                    </td>
                    <td className="border-t border-slate-200 px-2 py-1.5 text-right tabular-nums">
                      {brl(l.valorComReserva)}
                    </td>
                    <td className="border-t border-slate-200 px-2 py-1.5 text-right font-semibold tabular-nums text-slate-900">
                      {brl(l.totalLinha)}
                    </td>
                  </tr>
                ))}
                <tr className="bg-[#E8EEF4]">
                  <td
                    colSpan={7}
                    className="px-2 py-2 text-left font-bold text-slate-800"
                  >
                    SUBTOTAL
                  </td>
                  <td className="px-2 py-2 text-right font-bold tabular-nums text-slate-900">
                    {brl(grupo.subtotal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {addons.length > 0 ? (
        <section className="space-y-2">
          <h3 className="text-sm font-extrabold uppercase tracking-wide text-[#1F4E79]">
            Add-ons comerciais
          </h3>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-[#1F4E79] text-white">
                  <th className="px-3 py-2 text-left font-bold">Descrição</th>
                  <th className="px-3 py-2 text-right font-bold">
                    Valor mensal
                  </th>
                </tr>
              </thead>
              <tbody>
                {addons.map((a, idx) => (
                  <tr
                    key={`${a.descricao}-${idx}`}
                    className={idx % 2 === 0 ? "bg-white" : "bg-slate-50"}
                  >
                    <td className="border-t border-slate-200 px-3 py-1.5 text-slate-800">
                      {a.descricao}
                    </td>
                    <td className="border-t border-slate-200 px-3 py-1.5 text-right font-medium tabular-nums">
                      {brl(a.totalLinha ?? a.custoMensal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {formacao ? (
        <section className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[12px] text-slate-700">
          <p className="font-extrabold uppercase tracking-wide text-[#1F4E79]">
            Formação de preço (por dentro)
          </p>
          <p className="mt-1">
            Custo MO: {brl(formacao.custo_total_mensal)} → por dentro:{" "}
            {brl(formacao.preco_final_mensal)} (DA{" "}
            {formacao.percentual_despesas_administrativas}% · tributos{" "}
            {formacao.percentual_impostos}% · lucro {formacao.percentual_lucro}
            %)
          </p>
          <p className="mt-0.5">
            Add-ons no consolidado: {brl(formacao.addons_mensal ?? 0)}
          </p>
        </section>
      ) : null}

      <section className="overflow-hidden rounded-lg border border-amber-200">
        <table className="w-full border-collapse text-sm">
          <tbody>
            <tr className="bg-amber-50">
              <td className="px-4 py-3 font-bold text-slate-900">
                Valor mensal
              </td>
              <td className="px-4 py-3 text-right text-base font-extrabold tabular-nums text-slate-950">
                {brl(rascunho.valorMensal)}
              </td>
            </tr>
            <tr className="bg-amber-100">
              <td className="px-4 py-3 font-bold text-slate-900">
                Valor global ({rascunho.prazoMeses} meses)
              </td>
              <td className="px-4 py-3 text-right text-base font-extrabold tabular-nums text-slate-950">
                {brl(rascunho.valorGlobal)}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  );
}
