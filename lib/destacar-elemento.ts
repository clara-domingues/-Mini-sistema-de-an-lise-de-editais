const CLASSE = "topico-destacado-bid";
let timer: number | null = null;

/** Destaca temporariamente um bloco da tela (ex.: tópico do sumário). */
export function destacarElemento(elemento: HTMLElement | null | undefined) {
  if (!elemento) return;

  document.querySelectorAll(`.${CLASSE}`).forEach((no) => no.classList.remove(CLASSE));
  if (timer !== null) {
    window.clearTimeout(timer);
    timer = null;
  }

  elemento.classList.add(CLASSE);
  const reduzir = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  timer = window.setTimeout(() => {
    elemento.classList.remove(CLASSE);
    timer = null;
  }, reduzir ? 900 : 1600);
}
