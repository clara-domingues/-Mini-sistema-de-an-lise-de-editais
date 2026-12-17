import type { ReactNode } from "react";
import type {
  ResumoBidAchado,
  ResumoBidCustos,
  ResumoBidRevisao,
  ResumoBidSnapshot,
} from "@/lib/resumo-bid";
import { verificarFontesDivergentes } from "@/lib/resumo-bid";
import { destacarElemento } from "@/lib/destacar-elemento";
import { Fontes, frase, linkDocumento, Paragrafo, SinteseAchados } from "./Sintese";

export const painel = "rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-5";
export const textoSecundario = "text-sm text-slate-600 dark:text-slate-300";
export const botaoSecundario = "inline-flex items-center rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800";

const ESTADOS: Record<ResumoBidAchado["estado"], string> = {
  documentado: "Com fonte",
  derivado: "Derivado dos documentos",
  inferencia: "Inferência a confirmar",
  nao_localizado: "Não localizado na parte analisada",
};

function dataLocal(data?: string) {
  if (!data) return "Data a confirmar";
  const [ano, mes, dia] = data.split("-");
  return dia ? `${dia}/${mes}/${ano}` : data;
}

function Achado({ bidId, achado }: {
  bidId: string;
  achado: ResumoBidAchado;
}) {
  return (
    <li id={`achado-${achado.id}`} className="scroll-mt-24 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <h4 className="break-words font-semibold">{achado.titulo}</h4>
        {achado.prioridade !== "normal" ? <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">{achado.prioridade === "critica" ? "Crítico" : "Alta prioridade"}</span> : null}
      </div>
      <p className={`mt-1 ${textoSecundario}`}>{achado.descricao}</p>
      {achado.categoria === "prazo" ? (
        <p className="mt-2 text-sm font-semibold">{dataLocal(achado.data)}{achado.hora ? ` às ${achado.hora}` : " · Hora não informada"}{achado.fuso ? ` · ${achado.fuso}` : achado.hora ? " · Fuso não informado" : ""}</p>
      ) : null}
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{ESTADOS[achado.estado]}</p>
      <Fontes bidId={bidId} fontes={achado.fontes} />
    </li>
  );
}

function Grupo({ id, titulo, children }: { id: string; titulo: string; children: ReactNode }) {
  const tituloId = `${id}-titulo`;
  return (
    <section id={id} aria-labelledby={tituloId} tabIndex={-1} className="scroll-mt-36 wrap-anywhere px-4 py-4 sm:px-5">
      <h3 id={tituloId} className="mb-2 text-base font-bold">{titulo}</h3>
      {children}
    </section>
  );
}

function DetalhesGrupo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="w-fit cursor-pointer font-semibold text-blue-700 dark:text-blue-300">{rotulo}</summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

function abrirAchado(id: string) {
  const achado = document.getElementById(`achado-${id}`);
  const grupo = achado?.closest("details");
  if (grupo) grupo.open = true;
  if (!achado) return;
  window.requestAnimationFrame(() => {
    achado.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
    destacarElemento(achado);
  });
}

const linkInterno = "font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300";

export function AnaliseDocumental({ bidId, snapshot, revisao, desatualizado }: {
  bidId: string;
  snapshot: ResumoBidSnapshot;
  revisao: ResumoBidRevisao;
  versaoId: string;
  desatualizado: boolean;
}) {
  const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const prazos = snapshot.achados.filter((a) => a.categoria === "prazo").sort((a, b) => (a.data ?? "9999").localeCompare(b.data ?? "9999") || (a.hora ?? "").localeCompare(b.hora ?? ""));
  const proximoPrazo = !desatualizado ? prazos.find((a) => a.estado === "documentado" && a.data && a.data >= hoje) : undefined;
  const requisitos = snapshot.achados.filter((a) => a.categoria === "requisito");
  const pendencias = snapshot.achados.filter((a) => a.categoria === "risco" || a.categoria === "duvida");
  const pendentes = pendencias.filter((a) => revisao.itens[a.id]?.estado !== "concluida");
  const bloqueios = [...requisitos, ...pendencias].filter((a) => revisao.itens[a.id]?.avaliacao === "nao_atende" || (a.prioridade === "critica" && revisao.itens[a.id]?.estado !== "concluida" && revisao.itens[a.id]?.avaliacao !== "atende"));
  const escopo = snapshot.achados.filter((a) => a.categoria === "escopo" || a.categoria === "volumetria" || a.categoria === "oportunidade");
  const temDivergencia = verificarFontesDivergentes(snapshot.conflitos);
  const semConflito = (achado: ResumoBidAchado) => !temDivergencia(achado);
  const prazoEmConflito = proximoPrazo && temDivergencia(proximoPrazo);
  const arquivosIncompletos = snapshot.documentos.filter((doc) => doc.estado !== "completo" || doc.total === null);
  const completos = snapshot.documentos.length - arquivosIncompletos.length;

  const lista = (achados: ResumoBidAchado[]) => (
    <ul className="space-y-2">{achados.map((achado) => <Achado key={achado.id} bidId={bidId} achado={achado} />)}</ul>
  );

  return (
    <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-900">
      <Grupo id="decidir-bid" titulo="O que decidir primeiro">
        <p className={`${textoSecundario} leading-relaxed`}>
          {desatualizado ? "Confira os arquivos atualizados antes de decidir." : proximoPrazo && !prazoEmConflito ? (
            <>O próximo prazo documentado é <a href={`#achado-${proximoPrazo.id}`} onClick={() => abrirAchado(proximoPrazo.id)} className={linkInterno}>{dataLocal(proximoPrazo.data)} · {proximoPrazo.titulo}</a>.</>
          ) : prazoEmConflito ? "Os documentos divergem sobre o próximo prazo." : "O próximo prazo ainda precisa ser confirmado."}
          {snapshot.conflitos.length ? <> <a href="#conflitos-bid" className={linkInterno}>Confira as divergências</a> antes de fechar o cronograma ou assumir os valores em discussão.</> : null}
        </p>
        {bloqueios.length ? (
          <p className={`mt-1.5 ${textoSecundario} leading-relaxed`}>
            Confira estes possíveis bloqueios antes de decidir. {bloqueios.slice(0, 3).map((achado, index) => (
              <span key={achado.id}>{index ? ", " : ""}<a href={`#achado-${achado.id}`} onClick={() => abrirAchado(achado.id)} className={linkInterno}>{achado.titulo}</a></span>
            ))}{bloqueios.length > 3 ? ` e mais ${bloqueios.length - 3} nos detalhes abaixo` : ""}.
          </p>
        ) : null}
        {pendentes.length ? <a href="#pendencias-bid" className={`mt-2 inline-block text-sm ${linkInterno}`}>Dúvidas e riscos em aberto ({pendentes.length})</a> : null}
      </Grupo>

      {prazos.length ? (
        <Grupo id="agenda-bid" titulo="Agenda do BID">
          <SinteseAchados bidId={bidId} achados={prazos.filter(semConflito)} editorial={snapshot.sintese?.agenda} vazio="Confira as datas em discussão antes de adotar um prazo." ordenar={false} />
          <DetalhesGrupo rotulo={`Ver agenda completa (${prazos.length})`}>{lista(prazos)}</DetalhesGrupo>
        </Grupo>
      ) : null}

      {snapshot.conflitos.length ? (
        <Grupo id="conflitos-bid" titulo="Divergências entre documentos">
          <Paragrafo bidId={bidId} trechos={snapshot.conflitos.slice(0, 2).map((conflito) => ({
            id: conflito.id,
            texto: <><strong>{frase(conflito.titulo)}</strong> {frase(conflito.descricao)}</>,
            fontes: conflito.fontes,
          }))} />
          <DetalhesGrupo rotulo={`Conferir divergências (${snapshot.conflitos.length})`}><ul className="space-y-2">{snapshot.conflitos.map((conflito) => (
            <li key={conflito.id} className="rounded-lg border border-amber-200 p-3 dark:border-amber-900">
              <h4 className="font-semibold">{conflito.titulo}</h4>
              <p className={`mt-1 ${textoSecundario}`}>{conflito.descricao}</p>
              <Fontes bidId={bidId} fontes={conflito.fontes} />
            </li>
          ))}</ul></DetalhesGrupo>
        </Grupo>
      ) : null}

      <Grupo id="checklist-bid" titulo="Checklist de participação">
        <SinteseAchados bidId={bidId} achados={requisitos.filter(semConflito)} editorial={snapshot.sintese?.participacao} vazio={requisitos.length ? "Confira as divergências que afetam as condições de participação." : "Ainda não há requisitos estruturados. Confira a cobertura dos documentos."} />
        {requisitos.length ? <DetalhesGrupo rotulo={`Conferir requisitos (${requisitos.length})`}>{lista(requisitos)}</DetalhesGrupo> : null}
      </Grupo>

      {pendencias.length ? (
        <Grupo id="pendencias-bid" titulo="Dúvidas e riscos">
          <SinteseAchados bidId={bidId} achados={pendentes} vazio="A revisão dos pontos levantados foi concluída." />
          <DetalhesGrupo rotulo={`Conferir dúvidas e riscos (${pendencias.length})`}>
            {lista([...pendencias].sort((a, b) => ["critica", "alta", "normal"].indexOf(a.prioridade) - ["critica", "alta", "normal"].indexOf(b.prioridade)))}
          </DetalhesGrupo>
        </Grupo>
      ) : null}
      {escopo.length || snapshot.objeto ? (
        <Grupo id="escopo-bid" titulo="Escopo, volumetria e oportunidades">
          <SinteseAchados bidId={bidId} achados={escopo.filter(semConflito)} editorial={snapshot.sintese?.escopo} vazio={escopo.length ? "Confira as divergências antes de usar os dados de escopo." : snapshot.objeto} />
          {escopo.length ? <DetalhesGrupo rotulo={`Conferir achados de escopo (${escopo.length})`}>{lista(escopo)}</DetalhesGrupo> : null}
        </Grupo>
      ) : null}

      <Grupo id="cobertura-bid" titulo="Cobertura dos documentos">
        <p className={`${textoSecundario} leading-relaxed`}>
          {snapshot.documentos.length ? <>A leitura integral foi concluída em {completos} de {snapshot.documentos.length} {snapshot.documentos.length === 1 ? "arquivo" : "arquivos"}.</> : "Nenhum arquivo foi incluído nesta análise."}
          {arquivosIncompletos.length ? <>{" "}A leitura ficou incompleta ou sem confirmação de cobertura em <strong>{arquivosIncompletos.slice(0, 2).map((doc) => doc.nome).join(" e ")}</strong>{arquivosIncompletos.length > 2 ? " e em outros arquivos" : ""}. Confira esses documentos antes de decidir com base nas lacunas do resumo.</> : null}
          {!arquivosIncompletos.length && snapshot.estado === "parcial" ? " Há limitações na análise dos trechos. Confira os avisos antes de decidir." : null}
        </p>
        {snapshot.avisos.length || snapshot.documentos.length ? (
          <DetalhesGrupo rotulo="Conferir leitura e avisos por arquivo">
            {snapshot.avisos.length ? <ul className="mb-3 list-disc space-y-1 pl-4 text-sm text-amber-800 dark:text-amber-300">{snapshot.avisos.map((aviso, index) => <li key={`${index}-${aviso}`}>{aviso}</li>)}</ul> : null}
            <ul className="divide-y divide-slate-200 dark:divide-slate-700">
              {snapshot.documentos.map((doc) => (
                <li key={doc.documentoId ?? "principal"} className="py-2 text-sm">
                  <a href={linkDocumento(bidId, doc)} target="_blank" rel="noopener noreferrer" className="break-all font-semibold text-blue-700 underline dark:text-blue-300">{doc.nome}</a>
                  <p className="mt-1">{doc.estado === "completo" ? "Analisado" : doc.estado === "parcial" ? "Análise parcial" : "Não analisado"} · {doc.total === null ? `${doc.analisados} de ${doc.extraidos} partes extraídas analisadas · total do arquivo desconhecido` : `${doc.analisados}/${doc.total} partes analisadas`}</p>
                  {doc.avisos.length ? <ul className="mt-1 list-disc pl-4 text-amber-800 dark:text-amber-300">{doc.avisos.map((aviso, index) => <li key={`${index}-${aviso}`}>{aviso}</li>)}</ul> : null}
                </li>
              ))}
            </ul>
          </DetalhesGrupo>
        ) : null}
      </Grupo>
    </div>
  );
}

const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function CustosDoBid({ custos, abrir }: { custos: ResumoBidCustos | null; abrir: () => void }) {
  const valores = custos ? [
    ["Custo mensal", custos.custoMensal],
    ["Gastos únicos", custos.gastoUnico],
    ["Custos sob demanda", custos.sobDemanda],
    ["Preço comercial mensal", custos.precoComercial],
  ] as const : [];
  const provisoria = custos && (custos.provisorio || custos.itensSemPreco > 0 || custos.itensSemQuantidade > 0);
  const faltas = custos ? [
    custos.itensSemPreco > 0 ? `${custos.itensSemPreco} sem preço` : null,
    custos.itensSemQuantidade > 0 ? `${custos.itensSemQuantidade} sem quantidade` : null,
  ].filter(Boolean).join(" e ") : "";
  return (
    <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
      <Grupo id="estimativas-bid" titulo="Dimensionamento e estimativas">
        {custos ? (
          <>
            <p className={`${textoSecundario} leading-relaxed`}>
              {custos.custoMensal !== null ? <>O dimensionamento indica um custo mensal de <strong>{moeda.format(custos.custoMensal)}</strong>.</> : "O custo mensal depende dos dados do dimensionamento."}
              {custos.precoComercial !== null ? <> O preço comercial mensal calculado é <strong>{moeda.format(custos.precoComercial)}</strong>.</> : " O preço comercial mensal ainda está pendente."}
              {provisoria ? <span className="text-amber-800 dark:text-amber-300"> A estimativa é provisória. {faltas ? `Itens pendentes no dimensionamento (${faltas}).` : "Confira os itens e as premissas."}</span> : null}
            </p>
            <DetalhesGrupo rotulo="Ver composição da estimativa">
              <dl className="grid grid-cols-2 gap-3 text-sm">
                {valores.map(([label, valor]) => <div key={label}><dt className={textoSecundario}>{label}</dt><dd className="mt-0.5 font-semibold">{valor === null ? "Pendente" : moeda.format(valor)}</dd></div>)}
              </dl>
            </DetalhesGrupo>
          </>
        ) : <p className={textoSecundario}>As estimativas ficam disponíveis quando houver dados no dimensionamento.</p>}
        <button type="button" onClick={abrir} className={`${botaoSecundario} mt-3`}>Abrir Dimensionamento</button>
      </Grupo>
    </div>
  );
}
