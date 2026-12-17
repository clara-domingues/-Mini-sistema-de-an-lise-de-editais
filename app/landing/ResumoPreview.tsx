import Image from "next/image";
import styles from "./resumo-preview.module.css";

export default function ResumoPreview() {
  return (
    <section className={styles.preview} aria-labelledby="landing-preview-title">
      <div className={styles.toolbar}>
        <div className={styles.brand}>
          <Image src="/marca/bidmaster-simbolo.png" alt="" width={27} height={27} unoptimized />
          <span>Resumo do BID</span>
        </div>
        <p className={styles.example}>Exemplo de análise</p>
      </div>

      <div className={styles.content}>
        <h2 id="landing-preview-title" className={styles.title}>
          BID de serviços operacionais
        </h2>

        <dl className={styles.highlights}>
          <div className={styles.highlight}>
            <dt><span className={styles.calendar} aria-hidden="true" />Prazo de envio</dt>
            <dd>18 mar · 17h</dd>
          </div>
          <div className={`${styles.highlight} ${styles.risk}`}>
            <dt><span className={styles.riskDot} aria-hidden="true" />Risco a revisar</dt>
            <dd>Cobertura aos sábados</dd>
          </div>
        </dl>

        <div className={styles.evidence}>
          <p className={styles.evidenceLabel}>Exigência de habilitação</p>
          <p className={styles.requirement}>Comprovar a regularidade fiscal</p>
          <blockquote className={styles.excerpt}>
            “A proponente deverá apresentar certidão de regularidade fiscal.”
          </blockquote>
          <div className={styles.source}>
            <span className={styles.document} aria-hidden="true" />
            <span>Edital de referência · página 8</span>
            <span className={styles.sourceStatus}><span aria-hidden="true">✓</span> Com fonte</span>
          </div>
        </div>
      </div>
    </section>
  );
}
