import styles from "./FluxoDoBid.module.css";

type Glossario = { termo: string; texto: string };

type ItemFluxo = {
  titulo: string;
  detalhe: string;
  glossario?: Glossario[];
};

const entradas: ItemFluxo[] = [
  {
    titulo: "Edital / RFP",
    detalhe:
      "Documento do cliente com escopo, exigências, prazos e condições do serviço (PDF ou Word).",
    glossario: [
      {
        termo: "RFP",
        texto:
          "Request for Proposal — pedido formal de proposta: o cliente descreve o que precisa e pede orçamento/proposta.",
      },
      {
        termo: "Edital",
        texto:
          "Documento oficial (público ou privado) com as regras e o escopo do serviço a ser cotado.",
      },
    ],
  },
  {
    titulo: "RFI / volumetria",
    detalhe:
      "Planilha com postos, quantidades, locais e turnos — a base do dimensionamento.",
    glossario: [
      {
        termo: "RFI",
        texto:
          "Request for Information — planilha ou pedido de informações do cliente (postos, locais, escalas). Costuma chegar junto com o edital.",
      },
      {
        termo: "Volumetria",
        texto:
          "Quantificação do serviço: quantos postos, onde, em que turno. No BidMaster também existe uma etapa em que isso é organizado e confirmado antes da planilha de custo.",
      },
    ],
  },
  {
    titulo: "CCT",
    detalhe:
      "Convenção coletiva da região: pisos, benefícios e regras que entram no custo da mão de obra.",
    glossario: [
      {
        termo: "CCT",
        texto:
          "Convenção Coletiva de Trabalho — acordo da categoria (piso salarial, VT, VR, adicionais). Define muito do custo da mão de obra.",
      },
    ],
  },
  {
    titulo: "Catálogo",
    detalhe:
      "Itens e preços da empresa (EPI, exames, materiais, serviços) usados na composição.",
    glossario: [
      {
        termo: "EPI",
        texto:
          "Equipamento de Proteção Individual — botina, capacete, luvas etc., cobrados na composição do posto.",
      },
    ],
  },
  {
    titulo: "Cargos & kits",
    detalhe:
      "Funções (vigilante, porteiro…) e o kit padrão de cada uma — o que cada posto leva.",
    glossario: [
      {
        termo: "Kit",
        texto:
          "Lista padrão de itens vinculados a um cargo (EPI, exames, treinamentos) com quantidades típicas.",
      },
    ],
  },
];

const entregas: ItemFluxo[] = [
  {
    titulo: "Resumo",
    detalhe: "Leitura da IA: o que o cliente pediu, lacunas e sugestão de CCT.",
  },
  {
    titulo: "Planilha aberta",
    detalhe:
      "Custo detalhado por posto, encargos e itens — para revisar antes de fechar.",
    glossario: [
      {
        termo: "Planilha aberta",
        texto:
          "Planilha de custo detalhada (mão de obra, encargos, EPI, materiais). “Aberta” = transparente para a operação revisar linha a linha.",
      },
      {
        termo: "Encargos",
        texto:
          "Custos legais e trabalhistas sobre a mão de obra (INSS, FGTS, provisões etc.), além do salário base.",
      },
    ],
  },
  {
    titulo: "Proposta",
    detalhe: "Documento Word comercial (e técnico) no padrão da operação.",
  },
];

function GlossarioI({ termo, texto }: Glossario) {
  return (
    <span className={styles.glossario}>
      <button
        type="button"
        className={styles.glossarioBtn}
        aria-label={`Glossário: ${termo}`}
      >
        i
      </button>
      <span className={styles.glossarioTip} role="tooltip">
        <strong>{termo}</strong>
        <span>{texto}</span>
      </span>
    </span>
  );
}

function ItemLinha({ item }: { item: ItemFluxo }) {
  return (
    <li>
      <div className={styles.itemHead}>
        <strong>{item.titulo}</strong>
        {item.glossario?.map((g) => (
          <GlossarioI key={g.termo} termo={g.termo} texto={g.texto} />
        ))}
      </div>
      <span>{item.detalhe}</span>
    </li>
  );
}

export default function FluxoDoBid() {
  return (
    <section className={styles.layout} aria-labelledby="titulo-fluxo-bid">
      <div className={styles.panel}>
        <header className={styles.header}>
          <span className={styles.diagramIcon} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <div>
            <h2 id="titulo-fluxo-bid">Fluxo da oportunidade</h2>
            <p className={styles.subtitle}>
              Insumos entram · o motor calcula · saem as planilhas
            </p>
          </div>
        </header>

        <div className={styles.flow}>
          <div className={styles.group}>
            <h3 className={styles.label}>Entradas</h3>
            <ul className={styles.items} role="list">
              {entradas.map((item) => (
                <ItemLinha key={item.titulo} item={item} />
              ))}
            </ul>
          </div>

          <span className={styles.connector} aria-hidden="true" />

          <div className={styles.engine}>
            <span className={styles.engineIcon} aria-hidden="true">
              ✦
            </span>
            <h3>Motor BidMaster</h3>
            <p>IA + CCT + custos</p>
          </div>

          <span className={styles.connector} aria-hidden="true" />

          <div className={styles.group}>
            <h3 className={styles.label}>Entregas</h3>
            <ul className={`${styles.items} ${styles.outputs}`} role="list">
              {entregas.map((item) => (
                <ItemLinha key={item.titulo} item={item} />
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
