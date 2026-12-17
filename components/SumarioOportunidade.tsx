"use client";

import { useEffect, useState, type RefObject } from "react";
import styles from "./SumarioOportunidade.module.css";

type Topico = { id: string; label: string };

type Props = {
  tituloEtapa: string;
  topicos: readonly Topico[];
  conteudoRef: RefObject<HTMLElement | null>;
  aberto: boolean;
  topicoAtivo?: string | null;
  onClose: () => void;
  onNavegar: (id: string) => void;
};

export default function SumarioOportunidade({
  tituloEtapa,
  topicos,
  conteudoRef,
  aberto,
  topicoAtivo,
  onClose,
  onNavegar,
}: Props) {
  const [idsDisponiveis, setIdsDisponiveis] = useState<string[]>([]);

  useEffect(() => {
    const conteudo = conteudoRef.current;
    if (!aberto || !conteudo) return;

    let quadro = 0;
    const atualizar = () => {
      window.cancelAnimationFrame(quadro);
      quadro = window.requestAnimationFrame(() => {
        const proximos = topicos
          .filter(({ id }) => conteudo.contains(document.getElementById(id)))
          .map(({ id }) => id);
        setIdsDisponiveis((anteriores) =>
          anteriores.length === proximos.length && anteriores.every((id, indice) => id === proximos[indice])
            ? anteriores
            : proximos,
        );
      });
    };

    const observador = new MutationObserver(atualizar);
    observador.observe(conteudo, { childList: true, subtree: true, attributes: true, attributeFilter: ["id"] });
    atualizar();
    return () => {
      observador.disconnect();
      window.cancelAnimationFrame(quadro);
    };
  }, [aberto, conteudoRef, topicos]);

  const topicosVisiveis = topicos.filter(({ id }) => idsDisponiveis.includes(id));

  return (
    <div className={styles.painel}>
      <header className={styles.cabecalho}>
        <span className={styles.marca} aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M8 8h1m3 0h4M8 12h1m3 0h4m-8 4h1m3 0h4" />
          </svg>
        </span>
        <div className={styles.titulos}>
          <h2>Sumário do BID</h2>
          <p>{tituloEtapa}</p>
        </div>
        <button type="button" onClick={onClose} className={styles.fechar} aria-label="Fechar sumário">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <path d="m6 6 12 12M18 6 6 18" />
          </svg>
        </button>
      </header>

      <nav className={styles.navegacao} aria-label={`Tópicos de ${tituloEtapa}`}>
        {topicosVisiveis.length ? (
          <ul className={styles.lista}>
            {topicosVisiveis.map(({ id, label }) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  aria-current={topicoAtivo === id ? "location" : undefined}
                  className={styles.topico}
                  onClick={(event) => {
                    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                    event.preventDefault();
                    onNavegar(id);
                  }}
                >
                  <span>{label}</span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m9 6 6 6-6 6" />
                  </svg>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.vazio}>Os tópicos aparecem conforme o conteúdo da etapa é carregado.</p>
        )}
      </nav>
    </div>
  );
}
