import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import logo from "@/public/marca/bidmaster-fundo-claro.png";
import ResumoPreview from "./ResumoPreview";
import styles from "./landing.module.css";

const title = "BidMaster AI — Do edital à proposta";
const description = "Analise editais e anexos com IA, confira exigências nas fontes e organize o dimensionamento e a proposta no mesmo fluxo.";

export const metadata: Metadata = {
  title,
  description,
  openGraph: { title, description, type: "website", locale: "pt_BR" },
};

const etapas = [
  {
    titulo: "Leia os documentos",
    descricao: "Anexe o edital e os arquivos do BID. A IA organiza o escopo, os prazos, as exigências e os pontos que pedem atenção.",
    entrega: "Resumo com fontes",
  },
  {
    titulo: "Dimensione os custos",
    descricao: "Revise postos, escalas e quantidades. Confirme a CCT e os encargos antes de fechar a estimativa de custos.",
    entrega: "Planilha em Excel",
  },
  {
    titulo: "Prepare a proposta",
    descricao: "Gere os rascunhos comercial e técnico a partir do dimensionamento e revise os documentos antes de enviar.",
    entrega: "Rascunhos em Word",
  },
];

const entregas = [
  { formato: "XLSX", nome: "Planilha de dimensionamento", descricao: "Volumetria, itens e custos" },
  { formato: "DOCX", nome: "Proposta comercial", descricao: "Valores e condições comerciais" },
  { formato: "DOCX", nome: "Proposta técnica", descricao: "Escopo e descrição dos serviços" },
];

const duvidas = [
  {
    pergunta: "Quais arquivos posso usar na análise?",
    resposta: "Você pode enviar o edital e seus anexos em PDF, Word ou Excel. Se um PDF escaneado tiver pouco texto que a ferramenta consiga ler, essa limitação aparece na análise para revisão da equipe.",
  },
  {
    pergunta: "Como confiro uma informação encontrada pela IA?",
    resposta: "Quando o resumo localiza uma fonte, você pode consultar o trecho e abrir o arquivo correspondente. A análise também sinaliza divergências e partes do pacote que ficaram sem leitura.",
  },
  {
    pergunta: "Quem decide se vale a pena participar?",
    resposta: "A equipe decide. Revise a habilitação, registre as pendências no checklist e indique se a oportunidade segue para dimensionamento e proposta.",
  },
];

export default function LandingPage() {
  return (
    <div id="inicio" className={styles.page}>
      <a className={styles.skipLink} href="#conteudo">Pular para o conteúdo</a>

      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <a href="#inicio" className={styles.logo} aria-label="BidMaster AI, início">
            <Image src={logo} alt="" unoptimized />
          </a>
          <nav className={styles.nav} aria-label="Seções da página">
            <a href="#como-funciona">Como funciona</a>
            <a href="#recursos">Recursos</a>
            <a href="#duvidas">Dúvidas</a>
          </nav>
          <Link href="/login" className={styles.headerLink}>
            Entrar <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </header>

      <main id="conteudo" tabIndex={-1}>
        <section className={styles.hero} aria-labelledby="landing-titulo">
          <div className={`${styles.container} ${styles.heroGrid}`}>
            <div className={styles.heroCopy}>
              <p className={styles.kicker}>Gestão de oportunidades</p>
              <h1 id="landing-titulo">Do edital <span>à proposta.</span></h1>
              <p className={styles.lead}>
                Analise editais e anexos com IA, confira os pontos críticos na fonte
                e leve o escopo revisado para o dimensionamento e a proposta.
              </p>
              <div className={styles.actions}>
                <Link href="/login" className={styles.primaryLink}>
                  Acessar plataforma <span aria-hidden="true">↗</span>
                </Link>
                <a href="#como-funciona" className={styles.secondaryLink}>
                  Como funciona <span aria-hidden="true">↓</span>
                </a>
              </div>
              <p className={styles.formats}>Aceita PDF, Word e Excel</p>
            </div>

            <ResumoPreview />
          </div>
        </section>

        <section id="como-funciona" className={`${styles.container} ${styles.section}`} aria-labelledby="fluxo-titulo">
          <div className={styles.sectionHeading}>
            <h2 id="fluxo-titulo">Um fluxo para toda a proposta</h2>
            <p>A equipe confere o que a IA encontrou e decide como seguir em cada etapa.</p>
          </div>
          <ol className={styles.steps}>
            {etapas.map(({ titulo, descricao, entrega }, index) => (
              <li key={titulo} className={styles.step}>
                <span className={styles.stepNumber} aria-hidden="true">0{index + 1}</span>
                <h3>{titulo}</h3>
                <p>{descricao}</p>
                <span className={styles.deliverable}>{entrega}</span>
              </li>
            ))}
          </ol>
        </section>

        <section id="recursos" className={styles.resources} aria-labelledby="recursos-titulo">
          <div className={`${styles.container} ${styles.resourcesGrid}`}>
            <div className={styles.resourcesCopy}>
              <p className={styles.kicker}>Revisão comercial</p>
              <h2 id="recursos-titulo">Decida com as fontes à mão</h2>
              <p>Abra o trecho que sustenta cada ponto, compare documentos divergentes e acompanhe as pendências antes de concluir a proposta.</p>
              <ul className={styles.checks}>
                <li>Agenda de prazos com links para as fontes</li>
                <li>Checklist de habilitação e decisão Go / No-Go</li>
                <li>Pendências com responsável, prazo e andamento</li>
              </ul>
            </div>

            <div className={styles.output}>
              <h3>Arquivos para revisar e compartilhar</h3>
              <ul>
                {entregas.map(({ formato, nome, descricao }) => (
                  <li key={nome}>
                    <span className={`${styles.fileFormat} ${formato === "XLSX" ? styles.spreadsheet : ""}`}>{formato}</span>
                    <div>
                      <p>{nome}</p>
                      <small>{descricao}</small>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="duvidas" className={`${styles.container} ${styles.section} ${styles.faq}`} aria-labelledby="duvidas-titulo">
          <h2 id="duvidas-titulo">Dúvidas frequentes</h2>
          <div className={styles.questions}>
            {duvidas.map(({ pergunta, resposta }) => (
              <details key={pergunta}>
                <summary>{pergunta}</summary>
                <p>{resposta}</p>
              </details>
            ))}
          </div>
        </section>

        <section className={`${styles.container} ${styles.callout}`} aria-labelledby="acesso-titulo">
          <div>
            <h2 id="acesso-titulo">Tudo pronto para analisar seu próximo BID?</h2>
            <p>Entre para criar ou acompanhar suas oportunidades.</p>
          </div>
          <Link href="/login" className={styles.calloutLink}>
            Acessar plataforma <span aria-hidden="true">↗</span>
          </Link>
        </section>
      </main>

      <footer className={`${styles.container} ${styles.footer}`}>
        <a href="#inicio" className={styles.logo} aria-label="BidMaster AI, início">
          <Image src={logo} alt="" unoptimized />
        </a>
        <a href="#inicio">Voltar ao início <span aria-hidden="true">↑</span></a>
      </footer>
    </div>
  );
}
