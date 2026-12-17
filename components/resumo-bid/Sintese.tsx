import { useId, useState, type ReactNode } from "react";
import type { ResumoBidAchado, ResumoBidFonte, ResumoBidParagrafo } from "@/lib/resumo-bid";

export function linkDocumento(bidId: string, fonte: Pick<ResumoBidFonte, "documentoId" | "pagina">) {
  const documento = fonte.documentoId ? encodeURIComponent(fonte.documentoId) : "principal";
  const pagina = fonte.pagina ? `#page=${fonte.pagina}` : "";
  return `/api/editais/${encodeURIComponent(bidId)}/documentos/${documento}${pagina}`;
}

function chaveFonte(fonte: ResumoBidFonte) {
  return JSON.stringify([fonte.documentoId, fonte.localizador, fonte.trecho]);
}

function ListaFontes({ bidId, fontes }: { bidId: string; fontes: ResumoBidFonte[] }) {
  return (
    <ul className="space-y-2">
      {fontes.map((fonte, index) => (
        <li key={`${chaveFonte(fonte)}-${index}`} className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/70">
          <a href={linkDocumento(bidId, fonte)} target="_blank" rel="noopener noreferrer" className="wrap-anywhere font-semibold text-blue-700 underline dark:text-blue-300">
            {fonte.nome} · {fonte.localizador}
          </a>
          <blockquote className="mt-1 wrap-anywhere text-slate-700 dark:text-slate-200">“{fonte.trecho}”</blockquote>
        </li>
      ))}
    </ul>
  );
}

export function Fontes({ bidId, fontes }: { bidId: string; fontes: ResumoBidFonte[] }) {
  if (!fontes.length) return null;
  return (
    <details className="mt-2 text-sm">
      <summary className="mb-2 cursor-pointer font-medium text-blue-700 dark:text-blue-300">
        {fontes.length === 1 ? "Conferir fonte" : `Conferir ${fontes.length} fontes`}
      </summary>
      <ListaFontes bidId={bidId} fontes={fontes} />
    </details>
  );
}

type Trecho = { id: string; texto: ReactNode; fontes?: ResumoBidFonte[] };

export function Paragrafo({ bidId, trechos }: { bidId: string; trechos: Trecho[] }) {
  const id = useId();
  const [aberta, setAberta] = useState<string | null>(null);

  return (
    <div className="max-w-[82ch]">
      <p className="wrap-anywhere text-sm leading-relaxed text-slate-700 dark:text-slate-200">
        {trechos.map(({ id: trechoId, texto, fontes }, index) => (
          <span key={trechoId}>
            {index > 0 ? " " : null}{texto}
            {fontes?.length ? (
              <button
                type="button"
                aria-expanded={aberta === trechoId}
                aria-controls={`${id}-${trechoId}`}
                aria-label={`Fonte ${index + 1}, ${fontes.length} ${fontes.length === 1 ? "trecho" : "trechos"}`}
                onClick={() => setAberta((atual) => atual === trechoId ? null : trechoId)}
                className="ml-1.5 inline-flex min-h-6 items-center rounded-md border border-transparent bg-slate-100 px-1.5 align-baseline text-xs font-semibold text-blue-800 hover:border-blue-300 aria-expanded:border-blue-300 dark:bg-slate-800 dark:text-blue-200 dark:hover:border-blue-500"
              >
                Fonte {index + 1}{fontes.length > 1 ? ` +${fontes.length - 1}` : ""}
              </button>
            ) : null}
          </span>
        ))}
      </p>
      {trechos.map(({ id: trechoId, fontes }) => fontes?.length ? (
        <div id={`${id}-${trechoId}`} key={trechoId} hidden={aberta !== trechoId} className="mt-2 text-sm">
          {aberta === trechoId ? <ListaFontes bidId={bidId} fontes={fontes} /> : null}
        </div>
      ) : null)}
    </div>
  );
}

const prioridade: Record<ResumoBidAchado["prioridade"], number> = { critica: 0, alta: 1, normal: 2 };
const rotulo: Partial<Record<ResumoBidAchado["estado"], string>> = {
  derivado: "Derivado dos documentos",
  inferencia: "Hipótese a confirmar",
  nao_localizado: "Lacuna na leitura",
};

export function frase(texto: string) {
  const limpa = texto.replace(/\s+/g, " ").trim();
  return limpa && !/[.!?…]$/.test(limpa) ? `${limpa}.` : limpa;
}

export function SinteseAchados({ bidId, achados, editorial, vazio, ordenar = true }: {
  bidId: string;
  achados: ResumoBidAchado[];
  editorial?: ResumoBidParagrafo[];
  vazio: string;
  ordenar?: boolean;
}) {
  const porId = new Map(achados.map((achado) => [achado.id, achado]));
  const narrados = editorial?.flatMap((paragrafo) => {
    const origens = paragrafo.achados.map((id) => porId.get(id));
    if (!origens.length || origens.some((origem) => origem?.estado !== "documentado" || !origem.fontes.length)) return [];
    const fontes = origens.flatMap((origem) => origem?.fontes ?? []);
    return [{ texto: paragrafo.texto, fontes: [...new Map(fontes.map((fonte) => [chaveFonte(fonte), fonte])).values()] }];
  });

  if (narrados?.length) {
    return <div className="space-y-2">{narrados.map(({ texto, fontes }, index) => (
      <Paragrafo key={index} bidId={bidId} trechos={[{ id: `editorial-${index}`, texto: frase(texto), fontes }]} />
    ))}</div>;
  }

  const principais = ordenar ? [...achados].sort((a, b) => prioridade[a.prioridade] - prioridade[b.prioridade]) : achados;
  const trechos: Trecho[] = [];
  const vistos = new Set<string>();
  let comprimento = 0;
  for (const achado of principais) {
    const texto = frase(achado.descricao || achado.titulo);
    if (!texto || vistos.has(texto)) continue;
    if (trechos.length && (trechos.length >= 3 || comprimento + texto.length > 750)) break;
    vistos.add(texto);
    comprimento += texto.length;
    const estado = rotulo[achado.estado];
    trechos.push({
      id: achado.id,
      texto: estado ? <><strong>{estado}.</strong> {texto}</> : texto,
      fontes: achado.fontes,
    });
  }
  return trechos.length
    ? <Paragrafo bidId={bidId} trechos={trechos} />
    : <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{vazio}</p>;
}
