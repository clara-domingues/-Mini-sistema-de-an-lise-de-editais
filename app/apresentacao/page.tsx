import Link from "next/link";
import BidMasterBrand from "@/components/BidMasterBrand";
import Nav from "@/components/Nav";
import FluxoDoBid from "@/components/apresentacao/FluxoDoBid";
import styles from "./apresentacao.module.css";

const PASSOS = [
  {
    titulo: "Reúna os arquivos",
    descricao:
      "Anexe o edital/RFP, as planilhas e os demais documentos em PDF, Word ou Excel.",
  },
  {
    titulo: "Revise o resumo",
    descricao:
      "A IA identifica funções, quantidades e informações que ainda faltam nos documentos.",
  },
  {
    titulo: "Confirme a CCT",
    descricao:
      "Revise a convenção coletiva sugerida e confirme a que vale para o cálculo.",
  },
  {
    titulo: "Dimensione os custos",
    descricao:
      "Calcule a volumetria e os encargos com os cargos e o catálogo da empresa.",
  },
  {
    titulo: "Monte a proposta",
    descricao:
      "Gere o resumo comercial no padrão Seguro e os documentos em Word.",
  },
];

export default function ApresentacaoPage() {
  return (
    <div className={styles.shell}>
      <div className={styles.sidebar}>
        <Nav />
      </div>

      <main className={styles.main}>
        <nav className={styles.mobileNav} aria-label="Navegação da apresentação">
          <BidMasterBrand variant="compact" />
          <Link href="/" className={styles.backLink}>
            <span aria-hidden="true">←</span> Voltar ao painel
          </Link>
        </nav>

        <div className={styles.content}>
          <section className={styles.hero} aria-labelledby="apresentacao-titulo">
            <div className={styles.intro}>
              <p className={styles.eyebrow}>Para a equipe comercial</p>
              <h1 id="apresentacao-titulo">
                Da oportunidade <span>à proposta.</span>
              </h1>
              <p className={styles.lead}>
                O BidMaster reúne os documentos da oportunidade, interpreta as
                exigências e detalha os custos para você montar a proposta no
                padrão da operação.
              </p>
              <div className={styles.actions}>
                <Link href="/oportunidades" className={styles.primaryLink}>
                  Abrir oportunidades <span aria-hidden="true">→</span>
                </Link>
                <a href="#fluxo" className={styles.secondaryLink}>
                  Ver o fluxo <span aria-hidden="true">↓</span>
                </a>
              </div>
            </div>
          </section>

          <section
            id="fluxo"
            className={styles.diagram}
            aria-label="Fluxo da oportunidade"
          >
            <FluxoDoBid />
          </section>

          <section
            id="etapas"
            className={styles.steps}
            aria-labelledby="fluxo-titulo"
          >
            <h2 id="fluxo-titulo">Como funciona</h2>
            <ol className={styles.stepList} role="list">
              {PASSOS.map(({ titulo, descricao }, index) => (
                <li key={titulo}>
                  <span className={styles.stepNumber} aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3>{titulo}</h3>
                    <p>{descricao}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section className={styles.review} aria-labelledby="revisao-titulo">
            <div className={styles.reviewText}>
              <span className={styles.reviewMark} aria-hidden="true">
                ✓
              </span>
              <div>
                <h2 id="revisao-titulo">O envio fica com a sua equipe</h2>
                <p>
                  Revise os documentos e decida quando enviar a proposta ao
                  cliente.
                </p>
              </div>
            </div>
            <Link href="/oportunidades" className={styles.secondaryLink}>
              Ir para as oportunidades <span aria-hidden="true">→</span>
            </Link>
          </section>
        </div>
      </main>
    </div>
  );
}
