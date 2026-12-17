"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import BidMasterBrand from "@/components/BidMasterBrand";

type Turno = {
  id: number;
  requestId: string;
  question: string;
  answer: string | null;
  status: "running" | "completed" | "failed";
};

type Historico = { turns: Turno[]; nextCursor: number | null };
type EventoIntermediario = { type: "started"; creditUsed: boolean } | { type: "delta"; text: string };
type EventoFinal = { type: "done"; turn: Turno } | { type: "error"; error: string };
type TurnoLocal = {
  requestId: string;
  question: string;
  answer: string;
  error?: string;
  retryable?: boolean;
};

type Props = {
  editalId: string;
  editalTitle: string;
  briefingContext?: string;
  onClose?: () => void;
  active?: boolean;
};

const PERGUNTAS = [
  "Qual é o prazo para enviar a proposta?",
  "Quais são as exigências de habilitação?",
  "Que riscos precisam de atenção?",
];

async function buscarHistorico(editalId: string, before?: number, signal?: AbortSignal): Promise<Historico> {
  const query = new URLSearchParams({ editalId });
  if (before !== undefined) query.set("before", String(before));
  const response = await fetch(`/api/chat-edital?${query}`, { cache: "no-store", signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !Array.isArray(data.turns)) {
    throw new Error(typeof data?.error === "string" ? data.error : "Falha ao carregar o histórico da conversa.");
  }
  return data as Historico;
}

function juntarTurnos(atuais: Turno[], novos: Turno[]) {
  const porId = new Map(atuais.map((turno) => [turno.id, turno]));
  for (const turno of novos) porId.set(turno.id, turno);
  return [...porId.values()].sort((a, b) => a.id - b.id);
}

async function lerResposta(
  body: ReadableStream<Uint8Array>,
  onEvento: (evento: EventoIntermediario) => void,
): Promise<EventoFinal> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pendente = "";

  try {
    for (;;) {
      const { value, done } = await reader.read();
      pendente += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const linhas = pendente.split("\n");
      pendente = done ? "" : linhas.pop() ?? "";
      for (const linha of linhas) {
        if (!linha.trim()) continue;
        const evento = JSON.parse(linha) as EventoIntermediario | EventoFinal;
        if (evento.type === "done" || evento.type === "error") return evento;
        onEvento(evento);
      }
      if (done) throw new Error("A conexão foi interrompida antes da confirmação da resposta.");
    }
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

const Pergunta = memo(function Pergunta({ texto }: { texto: string }) {
  return (
    <div className="ml-auto max-w-[90%] rounded-2xl rounded-br-md bg-brand-blue px-3.5 py-2.5 text-sm leading-relaxed text-white">
      <span className="sr-only">Você: </span>
      <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{texto}</p>
    </div>
  );
});

const Resposta = memo(function Resposta({ texto, escrevendo = false }: { texto: string; escrevendo?: boolean }) {
  return (
    <div aria-busy={escrevendo || undefined}>
      <p className="mb-1.5 pl-1 text-xs font-semibold text-slate-600 dark:text-slate-400">Assistente do BID</p>
      <div className="rounded-2xl rounded-tl-md border border-slate-200 bg-white px-3.5 py-3 text-sm leading-relaxed [overflow-wrap:anywhere] dark:border-slate-700 dark:bg-slate-900 [&_a]:font-medium [&_a]:text-brand-blue [&_a]:underline [&_a]:underline-offset-2 dark:[&_a]:text-brand-soft [&_li+li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_p+p]:mt-3 [&_p+ul]:mt-2 [&_p+ol]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_h1]:text-base [&_h1]:font-bold [&_h2]:text-sm [&_h2]:font-bold [&_h3]:text-sm [&_h3]:font-semibold [&_h1:not(:first-child)]:mt-3 [&_h2:not(:first-child)]:mt-3 [&_h3:not(:first-child)]:mt-3 [&_th]:text-left [&_td]:border-t [&_td]:border-slate-200 dark:[&_td]:border-slate-700 [&_th]:p-2 [&_td]:p-2 [&_pre]:max-w-full [&_pre]:overflow-x-auto">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          skipHtml
          disallowedElements={["img"]}
          components={{
            a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
            table: ({ children }) => <div className="my-2 overflow-x-auto"><table>{children}</table></div>,
          }}
        >
          {texto}
        </ReactMarkdown>
        {escrevendo ? (
          <span aria-hidden="true" className="mt-2 inline-block h-3 w-1 rounded-sm bg-brand-blue motion-safe:animate-pulse dark:bg-brand-soft" />
        ) : null}
      </div>
    </div>
  );
});

export default function ChatEditalPanel({
  editalId,
  editalTitle,
  briefingContext = "",
  onClose,
  active = true,
}: Props) {
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [turnoLocal, setTurnoLocal] = useState<TurnoLocal | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const [estadoHistorico, setEstadoHistorico] = useState<"loading" | "ready" | "error">("loading");
  const [erroHistorico, setErroHistorico] = useState("");
  const [recarga, setRecarga] = useState(0);
  const [carregandoAnteriores, setCarregandoAnteriores] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const pending = useRef(false);
  const historicoCarregado = useRef(false);
  const posicaoAnterior = useRef<{ altura: number; topo: number } | null>(null);

  useEffect(() => {
    if (!active || historicoCarregado.current) return;
    const controller = new AbortController();
    void buscarHistorico(editalId, undefined, controller.signal).then((historico) => {
      if (controller.signal.aborted) return;
      historicoCarregado.current = true;
      setTurnos(historico.turns);
      setTurnoLocal((local) => historico.turns.some((turno) => turno.requestId === local?.requestId && turno.status === "completed") ? null : local);
      setCursor(historico.nextCursor);
      setEstadoHistorico("ready");
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setErroHistorico(error instanceof Error ? error.message : "Falha ao carregar o histórico da conversa.");
      setEstadoHistorico("error");
    });
    return () => controller.abort();
  }, [active, editalId, recarga]);

  useLayoutEffect(() => {
    const transcript = transcriptRef.current;
    if (!transcript || !active) return;
    const anterior = posicaoAnterior.current;
    if (anterior) {
      transcript.scrollTop = anterior.topo + transcript.scrollHeight - anterior.altura;
      posicaoAnterior.current = null;
    } else if (stickToBottom.current) {
      transcript.scrollTop = transcript.scrollHeight;
    }
  }, [active, turnos, turnoLocal, loading]);

  function recarregarHistorico() {
    historicoCarregado.current = false;
    setErroHistorico("");
    setEstadoHistorico("loading");
    setRecarga((valor) => valor + 1);
  }

  async function carregarAnteriores() {
    if (cursor === null || carregandoAnteriores) return;
    setCarregandoAnteriores(true);
    setErroHistorico("");
    try {
      const historico = await buscarHistorico(editalId, cursor);
      const transcript = transcriptRef.current;
      if (transcript) {
        posicaoAnterior.current = { altura: transcript.scrollHeight, topo: transcript.scrollTop };
        stickToBottom.current = false;
      }
      setTurnos((atuais) => juntarTurnos(atuais, historico.turns));
      setCursor(historico.nextCursor);
    } catch (error) {
      setErroHistorico(error instanceof Error ? error.message : "Falha ao carregar as mensagens anteriores.");
    } finally {
      setCarregandoAnteriores(false);
    }
  }

  function prepareQuestion(question: string) {
    setInput(question);
    inputRef.current?.focus();
  }

  async function handleSend(question = input.trim()) {
    if (!question || pending.current || estadoHistorico !== "ready") return;

    const requestId = turnoLocal?.retryable && turnoLocal.question === question
      ? turnoLocal.requestId
      : window.crypto.randomUUID();
    pending.current = true;
    stickToBottom.current = true;
    setInput((texto) => texto.trim() === question ? "" : texto);
    setTurnoLocal({ requestId, question, answer: "" });
    setLoading(true);

    let atualizouCredito = false;
    let respostaParcial = "";
    try {
      const response = await fetch("/api/chat-edital", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify({
          editalId,
          question,
          requestId,
          briefingContext: briefingContext || undefined,
        }),
      });
      if (!response.ok) {
        const data: { error?: unknown; retryable?: boolean } | null = await response.json().catch(() => null);
        setTurnoLocal({ requestId, question, answer: "", retryable: data?.retryable ?? response.status >= 500,
          error: typeof data?.error === "string" ? data.error : "Falha ao enviar a pergunta." });
        setInput((texto) => texto || question);
        return;
      }

      if (!response.body) throw new Error("Fluxo de resposta indisponível.");
      const resultado = await lerResposta(response.body, (evento) => {
        if (evento.type === "started" && evento.creditUsed && !atualizouCredito) {
          atualizouCredito = true;
          window.dispatchEvent(new Event("ai_credit_used"));
        }
        if (evento.type === "delta") {
          respostaParcial += evento.text;
          setTurnoLocal({ requestId, question, answer: respostaParcial });
        }
      });

      if (resultado.type === "error") {
        setTurnoLocal({ requestId, question, answer: respostaParcial, error: resultado.error });
        return;
      }

      if (resultado.turn.requestId !== requestId || resultado.turn.status !== "completed") {
        throw new Error("A resposta ainda aguarda confirmação.");
      }
      setTurnos((atuais) => juntarTurnos(atuais, [resultado.turn]));
      setTurnoLocal(null);
    } catch {
      setTurnoLocal({ requestId, question, answer: respostaParcial, retryable: true,
        error: "A conexão foi interrompida antes da confirmação da resposta." });
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  const pronto = estadoHistorico === "ready";

  return (
    <section
      aria-label="Assistente da oportunidade"
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-white text-slate-950 dark:bg-slate-900 dark:text-slate-100"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-white/10 bg-brand-navy px-4 py-4 text-white dark:bg-slate-950">
        <div className="shrink-0" aria-hidden="true">
          <BidMasterBrand variant="mark" className="size-9" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold leading-tight">Assistente do BID</h2>
          <p className="mt-0.5 truncate text-xs text-slate-300" title={editalTitle}>{editalTitle}</p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar chat"
            className="grid size-9 shrink-0 place-items-center rounded-lg text-xl leading-none text-slate-200 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft"
          >
            <span aria-hidden="true">×</span>
          </button>
        ) : null}
      </header>

      <div
        ref={transcriptRef}
        role="log"
        aria-label="Conversa com o assistente"
        aria-relevant="additions"
        onScroll={(event) => {
          const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
          stickToBottom.current = scrollHeight - scrollTop - clientHeight < 100;
        }}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-slate-50 px-4 py-6 dark:bg-slate-950/75"
      >
        {estadoHistorico === "loading" ? (
          <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Carregando conversa…</p>
        ) : null}

        {erroHistorico ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/45 dark:text-amber-100">
            <p role="alert">{erroHistorico}</p>
            {estadoHistorico === "error" ? (
              <button type="button" onClick={recarregarHistorico} className="mt-2 font-semibold underline underline-offset-2">Tentar novamente</button>
            ) : null}
          </div>
        ) : null}

        {pronto && cursor !== null ? (
          <div className="text-center">
            <button type="button" onClick={() => void carregarAnteriores()} disabled={carregandoAnteriores} className="rounded-lg px-3 py-2 text-sm font-semibold text-brand-blue hover:underline disabled:opacity-60 dark:text-brand-soft">
              {carregandoAnteriores ? "Carregando mensagens…" : "Carregar mensagens anteriores"}
            </button>
          </div>
        ) : null}

        {pronto && !turnos.length && !turnoLocal ? (
          <div>
            <h3 className="text-lg font-semibold tracking-tight">O que você quer conferir?</h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              Pergunte sobre os documentos desta oportunidade.
            </p>
            <ul className="mt-5 space-y-2">
              {PERGUNTAS.map((question) => (
                <li key={question}>
                  <button
                    type="button"
                    onClick={() => prepareQuestion(question)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-left text-sm font-medium text-slate-800 transition hover:border-brand-blue/40 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-brand-soft/40 dark:hover:bg-slate-800"
                  >
                    {question}
                    <span className="shrink-0 text-brand-blue dark:text-brand-soft" aria-hidden="true">→</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {turnos.filter((turno) => turno.requestId !== turnoLocal?.requestId).map((turno) => (
          <article key={turno.requestId} className="min-w-0 space-y-3">
            <Pergunta texto={turno.question} />
            {turno.answer ? <Resposta texto={turno.answer} /> : (
              <p className="px-1 text-sm text-slate-600 dark:text-slate-300">
                {turno.status === "running" ? "Aguardando confirmação da resposta." : "Resposta indisponível."}
              </p>
            )}
          </article>
        ))}

        {pronto && !loading && turnos.some((turno) => turno.status === "running" && turno.requestId !== turnoLocal?.requestId) ? (
          <button type="button" onClick={recarregarHistorico} className="rounded-lg px-1 text-sm font-semibold text-brand-blue hover:underline dark:text-brand-soft">
            Atualizar histórico
          </button>
        ) : null}

        {turnoLocal ? (
          <article key={turnoLocal.requestId} className="min-w-0 space-y-3">
            <Pergunta texto={turnoLocal.question} />
            {turnoLocal.answer ? <Resposta texto={turnoLocal.answer} escrevendo={loading} /> : null}
            {loading && !turnoLocal.answer ? (
              <p role="status" className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                <span aria-hidden="true" className="inline-flex h-2.5 w-2.5 rounded-full bg-brand-blue motion-safe:animate-pulse dark:bg-brand-soft" />
                Consultando os documentos…
              </p>
            ) : null}
            {turnoLocal.error ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/45 dark:text-amber-100">
                <p role="alert">{turnoLocal.answer ? "Resposta parcial. " : ""}{turnoLocal.error}</p>
                {turnoLocal.retryable ? (
                  <button type="button" onClick={() => void handleSend(turnoLocal.question)} className="mt-2 font-semibold underline underline-offset-2">
                    Tentar novamente
                  </button>
                ) : null}
              </div>
            ) : null}
          </article>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-slate-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-slate-800 dark:bg-slate-900">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSend();
          }}
          className="flex items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5 focus-within:border-brand-blue focus-within:ring-2 focus-within:ring-brand-blue/20 dark:border-slate-700 dark:bg-slate-950"
        >
          <textarea
            ref={inputRef}
            aria-label="Pergunta sobre a oportunidade"
            rows={1}
            maxLength={8000}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void handleSend();
              }
            }}
            placeholder="Escreva sua pergunta…"
            className="field-sizing-content max-h-28 min-w-0 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-slate-500 dark:placeholder:text-slate-400"
          />
          <button
            type="submit"
            disabled={!pronto || loading || !input.trim()}
            className="shrink-0 rounded-lg bg-brand-blue px-3 py-2 text-sm font-semibold text-white transition hover:bg-brand-blue-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue disabled:cursor-not-allowed disabled:opacity-50"
          >
            Enviar
          </button>
        </form>
      </div>
    </section>
  );
}
