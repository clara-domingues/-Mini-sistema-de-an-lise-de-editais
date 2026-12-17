"use client";

import type { BriefingComercial } from "@/lib/briefing-comercial";

type Props = {
  briefing: BriefingComercial;
  funcoes?: string[];
  grupos?: [string, number][];
};

function SecaoLista({
  titulo,
  itens,
  tom = "neutro",
}: {
  titulo: string;
  itens: string[];
  tom?: "neutro" | "alerta" | "positivo";
}) {
  if (!itens.length) return null;
  const border =
    tom === "alerta"
      ? "border-amber-200 dark:border-amber-900"
      : tom === "positivo"
        ? "border-emerald-200 dark:border-emerald-900"
        : "border-slate-200 dark:border-slate-700";
  const title =
    tom === "alerta"
      ? "text-amber-900 dark:text-amber-200"
      : tom === "positivo"
        ? "text-emerald-900 dark:text-emerald-200"
        : "text-slate-900 dark:text-white";

  return (
    <div className={`rounded-xl border ${border} bg-slate-50/80 p-4 dark:bg-slate-800/40`}>
      <h3 className={`text-sm font-bold ${title}`}>{titulo}</h3>
      <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        {itens.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export default function BriefingComercialView({
  briefing,
  funcoes = [],
  grupos = [],
}: Props) {
  return (
    <div className="space-y-4">
      {briefing.objeto ? (
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Objeto / leitura comercial
          </h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {briefing.objeto}
          </p>
        </div>
      ) : null}

      {briefing.contexto_cliente ? (
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Contexto do cliente
          </h3>
          <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {briefing.contexto_cliente}
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <SecaoLista titulo="Escopo dos serviços" itens={briefing.escopo_servicos} />
        <SecaoLista
          titulo="Volumetria (síntese)"
          itens={briefing.volumetria_sintese}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SecaoLista titulo="Dúvidas em aberto" itens={briefing.duvidas} tom="alerta" />
        <SecaoLista titulo="Riscos" itens={briefing.riscos} tom="alerta" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SecaoLista
          titulo="Oportunidades"
          itens={briefing.oportunidades}
          tom="positivo"
        />
        <SecaoLista titulo="Pontos de atenção" itens={briefing.pontos_atencao} />
      </div>

      <SecaoLista titulo="Próximos passos" itens={briefing.proximos_passos} />

      {(funcoes.length > 0 || grupos.length > 0) && (
        <details className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <summary className="cursor-pointer text-sm font-bold text-slate-700 dark:text-slate-200">
            Funções / itens operacionais (detalhe)
          </summary>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Funções / itens
              </h4>
              {funcoes.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">Nenhuma função listada.</p>
              ) : (
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-sm text-slate-700 dark:text-slate-300">
                  {funcoes.map((f) => (
                    <li
                      key={f}
                      className="truncate border-b border-slate-100 py-1 dark:border-slate-800"
                    >
                      {f}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Por grupo de custo
              </h4>
              {grupos.length === 0 ? (
                <p className="mt-1 text-sm text-slate-500">—</p>
              ) : (
                <ul className="mt-2 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                  {grupos.map(([g, n]) => (
                    <li key={g} className="flex justify-between gap-2">
                      <span>{g.replace(/_/g, " ")}</span>
                      <span className="font-semibold tabular-nums">{n}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </details>
      )}
    </div>
  );
}
