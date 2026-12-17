"use client";

import { useState } from "react";
import Nav from "@/components/Nav";
import {
  BLOCOS_MAPA_NOVATI,
  CATEGORIAS_DETALHE_NOVATI,
  montarResumoTextoNovati,
  type CategoriaDetalheNovati,
  type ItemMapaNovati,
  type StatusOrigem,
} from "@/lib/novati-mapa-dados";

function badgeClass(status: StatusOrigem): string {
  switch (status) {
    case "API Novati (futuro)":
      return "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300";
    case "Export V1 hoje":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300";
    case "Cliente":
      return "bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200";
    case "Público/BidMaster":
      return "bg-violet-100 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300";
    case "Gerado no BidMaster":
      return "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200";
    case "Manual hoje":
    default:
      return "bg-orange-100 text-orange-900 dark:bg-orange-950/40 dark:text-orange-200";
  }
}

function ItemCard({ item }: { item: ItemMapaNovati }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-base font-bold text-slate-950 dark:text-white">
          {item.nome}
        </h3>
        <span
          className={`rounded-lg px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${badgeClass(item.status)}`}
        >
          {item.status}
        </span>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
        {item.oQueE}
      </p>
      <dl className="mt-5 grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Origem atual
          </dt>
          <dd className="mt-1.5 text-slate-800 dark:text-slate-200">
            {item.origemAtual}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Destino futuro
          </dt>
          <dd className="mt-1.5 text-slate-800 dark:text-slate-200">
            {item.destinoFuturo}
          </dd>
        </div>
      </dl>
      {item.nota ? (
        <p className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          {item.nota}
        </p>
      ) : null}
    </article>
  );
}

function CategoriaDetalhe({ cat }: { cat: CategoriaDetalheNovati }) {
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="border-b border-slate-200 px-5 py-5 dark:border-slate-800 sm:px-6">
        <h3 className="text-lg font-bold text-slate-950 dark:text-white">
          {cat.titulo}
        </h3>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          {cat.resumo}
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
            <tr>
              <th className="px-5 py-3 sm:px-6">Campo</th>
              <th className="px-5 py-3 sm:px-6">Descrição</th>
              <th className="px-5 py-3 sm:px-6">Uso</th>
              <th className="px-5 py-3 sm:px-6">Exemplo</th>
            </tr>
          </thead>
          <tbody>
            {cat.campos.map((c) => (
              <tr
                key={c.campo}
                className="border-t border-slate-100 dark:border-slate-800"
              >
                <td className="px-5 py-3.5 align-top font-semibold text-slate-900 dark:text-slate-100 sm:px-6">
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[12px] dark:bg-slate-800">
                    {c.campo}
                  </code>
                </td>
                <td className="max-w-md px-5 py-3.5 align-top leading-relaxed text-slate-600 dark:text-slate-300 sm:px-6">
                  {c.descricao}
                </td>
                <td className="whitespace-nowrap px-5 py-3.5 align-top sm:px-6">
                  <span
                    className={
                      c.obrigatorio
                        ? "rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-bold uppercase text-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                        : "rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }
                  >
                    {c.obrigatorio ? "Obrigatório" : "Opcional"}
                  </span>
                </td>
                <td className="px-5 py-3.5 align-top text-slate-500 dark:text-slate-400 sm:px-6">
                  {c.exemplo ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

export default function NovatiMapaPage() {
  const [copiado, setCopiado] = useState(false);

  async function copiarResumo() {
    const texto = montarResumoTextoNovati();
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2200);
    } catch {
      window.prompt("Copie o texto abaixo:", texto);
    }
  }

  return (
    <div className="flex min-h-screen w-full bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="print:hidden">
        <Nav />
      </div>

      <main className="mx-auto min-w-0 max-w-5xl flex-1 px-4 py-10 sm:px-8 lg:px-10 print:max-w-none print:px-0 print:py-0">
        <div className="flex flex-col gap-16 sm:gap-20">
          <header className="flex flex-col gap-6 border-b border-slate-200 pb-10 dark:border-slate-800 print:border-slate-300 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-sky-700 dark:text-sky-300">
                Integração · handoff
              </p>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Mapa de dados Novati
              </h1>
              <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Lista para encaminhar aos responsáveis do Novati: o que o
                BidMaster precisa buscar automaticamente no futuro (itens,
                postos, kits…) e o que{" "}
                <strong className="font-semibold text-slate-800 dark:text-slate-200">
                  não
                </strong>{" "}
                depende deles (CCT pública, RFI do cliente, etc.).
              </p>
            </div>

            <div className="flex flex-wrap gap-3 print:hidden">
              <button
                type="button"
                onClick={() => void copiarResumo()}
                className="rounded-xl bg-sky-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-500"
              >
                {copiado ? "Copiado" : "Copiar resumo"}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                Imprimir / PDF
              </button>
            </div>
          </header>

          <section className="rounded-2xl border border-sky-200 bg-sky-50/80 px-5 py-5 text-sm leading-relaxed text-sky-950 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100 sm:px-6 sm:py-6 print:border-slate-300 print:bg-transparent">
            <p className="font-semibold">Como ler este mapa</p>
            <ul className="mt-3 list-disc space-y-2 pl-5 text-sky-900/90 dark:text-sky-100/90">
              <li>
                <strong>Buscar no Novati</strong> — cadastros mestres; integração
                futura via API.
              </li>
              <li>
                <strong>Detalhamento por categoria</strong> — campos concretos
                (itens, postos, kits, parâmetros).
              </li>
              <li>
                <strong>Não vem do Novati</strong> — cliente, fonte pública ou
                gerado no BidMaster.
              </li>
              <li>
                <strong>BidMaster envia ao Novati</strong> — sentido inverso já
                existente (export de carga V1).
              </li>
            </ul>
          </section>

          {/* Bloco 1: buscar */}
          <section className="flex flex-col gap-8">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-2xl">
                {BLOCOS_MAPA_NOVATI[0].titulo}
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {BLOCOS_MAPA_NOVATI[0].descricao}
              </p>
            </div>
            <div className="grid gap-5">
              {BLOCOS_MAPA_NOVATI[0].itens.map((item) => (
                <ItemCard key={item.id} item={item} />
              ))}
            </div>
          </section>

          {/* Detalhamento por categoria */}
          <section
            id="detalhamento"
            className="flex flex-col gap-8 border-t border-slate-200 pt-16 dark:border-slate-800 sm:pt-20"
          >
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-sky-700 dark:text-sky-300">
                Especificação para o time Novati
              </p>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-2xl">
                Detalhamento por categoria
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Campos que o BidMaster precisa receber na API futura, agrupados
                como a operação trabalha: itens, postos/cargos, kits e
                parâmetros.
              </p>
            </div>
            <div className="flex flex-col gap-10">
              {CATEGORIAS_DETALHE_NOVATI.map((cat) => (
                <CategoriaDetalhe key={cat.id} cat={cat} />
              ))}
            </div>
          </section>

          {/* Bloco 2: não vem */}
          <section className="flex flex-col gap-8 border-t border-slate-200 pt-16 dark:border-slate-800 sm:pt-20">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-2xl">
                {BLOCOS_MAPA_NOVATI[1].titulo}
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {BLOCOS_MAPA_NOVATI[1].descricao}
              </p>
            </div>
            <div className="grid gap-5">
              {BLOCOS_MAPA_NOVATI[1].itens.map((item) => (
                <ItemCard key={item.id} item={item} />
              ))}
            </div>
          </section>

          {/* Bloco 3: envia */}
          <section className="flex flex-col gap-8 border-t border-slate-200 pt-16 dark:border-slate-800 sm:pt-20">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-2xl">
                {BLOCOS_MAPA_NOVATI[2].titulo}
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                {BLOCOS_MAPA_NOVATI[2].descricao}
              </p>
            </div>
            <div className="grid gap-5">
              {BLOCOS_MAPA_NOVATI[2].itens.map((item) => (
                <ItemCard key={item.id} item={item} />
              ))}
            </div>
          </section>

          <p className="pb-6 text-center text-xs text-slate-500 print:hidden">
            Lista curada em{" "}
            <code className="rounded bg-slate-200 px-1 dark:bg-slate-800">
              lib/novati-mapa-dados.ts
            </code>{" "}
            — atualize quando o time Novati confirmar o que já existe no ERP.
          </p>
        </div>
      </main>
    </div>
  );
}
