
"use client";

import { useEffect, useRef, useState } from "react";

type MensagemUI = {
  role: "user" | "assistant";
  content: string;
  alteracoes?: string[];
  rejeitadas?: string[];
};

type RespostaAgente = {
  success?: boolean;
  error?: string;
  resposta?: string;
  itens?: unknown[];
  alteracoes?: string[];
  rejeitadas?: string[];
  houveAlteracao?: boolean;
};

type Props<T extends object> = {
  editalId: string;
  /** Itens atuais da planilha, inclusive edições ainda não salvas. */
  itens: T[];
  /** Controlado pela planilha. */
  aberto: boolean;
  onFechar: () => void;
  /** Chamado quando o agente alterou algo. */
  onItensAtualizados: (itens: T[], mensagem: string) => void;
  podeDesfazer: boolean;
  onDesfazer: () => void;
};

// Sugestões só de consulta (não alteram a planilha).
const SUGESTOES = [
  "Quais itens estão sem preço?",
  "Quais itens são EPIs?",
  "Resuma o escopo desta oportunidade",
];

export default function ChatDimensionamento<T extends object>({
  editalId,
  itens,
  aberto,
  onFechar,
  onItensAtualizados,
  podeDesfazer,
  onDesfazer,
}: Props<T>) {
  const [mensagens, setMensagens] = useState<MensagemUI[]>([
    {
      role: "assistant",
      content:
        "Olá! Posso consultar a planilha e fazer ajustes para você. Por exemplo: “coloque quantidade 10 no sabão líquido” ou “adicione luva de raspa do catálogo”.",
    },
  ]);

  const [input, setInput] = useState("");
  const [enviando, setEnviando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (aberto) {
      fimRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [mensagens, enviando, aberto]);

  async function enviar(textoOverride?: string) {
    const texto = (textoOverride ?? input).trim();

    if (!texto || enviando) return;

    const historico: MensagemUI[] = [
      ...mensagens,
      { role: "user", content: texto },
    ];

    setMensagens(historico);
    setInput("");
    setEnviando(true);

    try {
      const res = await fetch(
        "/api/chat-edital/dimensionamento/agente",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            editalId,
            itens,
            // O servidor busca os documentos diretamente no Supabase.
            mensagens: historico.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        }
      );

      const data = (await res.json()) as RespostaAgente;

      if (!res.ok || !data.success) {
        setMensagens([
          ...historico,
          {
            role: "assistant",
            content: `⚠️ ${
              data.error || "Erro ao consultar o assistente."
            }`,
          },
        ]);
        return;
      }

      window.dispatchEvent(new Event("ai_credit_used"));

      setMensagens([
        ...historico,
        {
          role: "assistant",
          content: data.resposta ?? "Pronto.",
          alteracoes: data.alteracoes,
          rejeitadas: data.rejeitadas,
        },
      ]);

      if (data.houveAlteracao && Array.isArray(data.itens)) {
        onItensAtualizados(
          data.itens as T[],
          "Ajustes do assistente aplicados na planilha. Clique em “Salvar alterações” para gravar."
        );
      }
    } catch {
      setMensagens([
        ...historico,
        {
          role: "assistant",
          content: "⚠️ Falha ao conectar ao assistente.",
        },
      ]);
    } finally {
      setEnviando(false);
    }
  }

  // O componente continua montado quando fechado:
  // a conversa não se perde ao recolher.
  if (!aberto) return null;

  return (
    <aside
      className="relative order-first w-full xl:order-0 xl:w-80 xl:shrink-0 2xl:w-96"
      aria-label="Assistente do dimensionamento"
    >
      <div className="flex h-128 flex-col rounded-2xl border border-slate-200 bg-slate-50 shadow-sm dark:border-slate-800 dark:bg-slate-950 xl:absolute xl:inset-0 xl:h-auto">
        {/* Cabeçalho */}
        <header className="sticky top-0 z-10 flex items-center justify-between rounded-t-2xl border-b-2 border-blue-600 bg-slate-950 px-5 py-4 text-white">
          <div className="flex items-center gap-3">
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-sm font-bold shadow-lg shadow-blue-900/40">
              IA
              <span className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-slate-950 bg-emerald-400" />
            </div>

            <div>
              <h3 className="text-sm font-bold leading-tight">
                Assistente do dimensionamento
              </h3>
              <p className="text-xs text-slate-400">
                Consulta e ajusta a planilha
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onFechar}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-800 hover:text-white"
            aria-label="Recolher assistente"
            title="Recolher assistente"
          >
            ✕
          </button>
        </header>

        {/* Mensagens */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5">
          {mensagens.map((m, idx) => (
            <div
              key={idx}
              className={`flex items-end gap-2 ${
                m.role === "user" ? "justify-end" : "justify-start"
              }`}
            >
              {m.role === "assistant" && (
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                  IA
                </div>
              )}

              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm shadow-sm ${
                  m.role === "user"
                    ? "rounded-br-sm bg-blue-600 text-white"
                    : "rounded-bl-sm border border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                }`}
              >
                <p className="whitespace-pre-wrap leading-relaxed">
                  {m.content}
                </p>

                {m.alteracoes && m.alteracoes.length > 0 && (
                  <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                    <p className="mb-1.5 font-semibold">
                      ✓ Alterações aplicadas
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                      {m.alteracoes.map((a, i) => (
                        <li key={i}>{a}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {m.rejeitadas && m.rejeitadas.length > 0 && (
                  <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                    <p className="mb-1.5 font-semibold">
                      Não foi possível aplicar
                    </p>
                    <ul className="list-inside list-disc space-y-1">
                      {m.rejeitadas.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          ))}

          {/* Sugestões iniciais */}
          {mensagens.length === 1 && !enviando && (
            <div className="flex flex-wrap gap-2 pl-9">
              {SUGESTOES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void enviar(s)}
                  className="rounded-full border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 transition hover:bg-blue-50 dark:border-blue-900 dark:bg-slate-900 dark:text-blue-300 dark:hover:bg-slate-800"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {/* Indicador de carregamento */}
          {enviando && (
            <div className="flex items-end gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[10px] font-bold text-white">
                IA
              </div>

              <div className="flex items-center gap-2 rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 text-sm text-slate-500 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                <span className="h-2 w-2 animate-bounce rounded-full bg-blue-600" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-blue-600 [animation-delay:0.2s]" />
                <span className="h-2 w-2 animate-bounce rounded-full bg-blue-600 [animation-delay:0.4s]" />
                <span>Analisando a planilha...</span>
              </div>
            </div>
          )}

          <div ref={fimRef} />
        </div>

        {/* Campo de escrita */}
        <div className="sticky bottom-0 z-10 space-y-2 rounded-b-2xl border-t border-slate-200 bg-white p-4 shadow-[0_-8px_16px_-12px_rgba(0,0,0,0.3)] dark:border-slate-800 dark:bg-slate-900">
          {podeDesfazer && (
            <button
              type="button"
              onClick={onDesfazer}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              ↶ Desfazer última alteração do assistente
            </button>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void enviar();
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Peça um ajuste ou faça uma pergunta..."
              className="flex-1 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:ring-blue-950"
            />

            <button
              type="submit"
              disabled={enviando || !input.trim()}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
            >
              Enviar
            </button>
          </form>

          <p className="text-center text-[11px] text-slate-500">
            Os ajustes só são gravados ao clicar em “Salvar alterações”.
          </p>
        </div>
      </div>
    </aside>
  );
}
