import styles from "./AnaliseEmAndamento.module.css";

type Props = {
  temVersaoAnterior: boolean;
};

export default function AnaliseEmAndamento({ temVersaoAnterior }: Props) {
  return (
    <div className={styles.root} role="status" aria-atomic="true">
      <div className={styles.notice}>
        <div className={styles.text}>
          <p className={styles.title}>
            <span className={styles.light} aria-hidden="true" />
            Analisando os documentos
          </p>
          <p className={styles.description}>
            O BidMaster está lendo os arquivos e conferindo as fontes do resumo.
            {temVersaoAnterior ? " O resumo anterior continua disponível." : ""}
          </p>
        </div>

        <div className={styles.scene} aria-hidden="true">
          <div className={styles.robot}>
            <span className={styles.visor} />
          </div>
          <span className={styles.connection} />
          <div className={styles.paper}>
            <span className={styles.lines} />
            <span className={styles.scanner} />
          </div>
        </div>
      </div>
    </div>
  );
}
