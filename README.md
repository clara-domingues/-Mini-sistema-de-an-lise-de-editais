This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Resumo do BID

A análise inicial roda na aba **Resumo** ao cadastrar uma oportunidade com documentos. A geração da planilha começa na aba **Dimensionamento**. Resumos anteriores continuam disponíveis para consulta.

O resumo usa `gpt-6.2-sol` por padrão, com raciocínio médio. Configure `OPENAI_MODEL_RESUMO` no servidor para escolher outro modelo compatível com saída JSON. `OPENAI_MODEL_EXTRACAO` controla o dimensionamento.

Antes de publicar a aplicação, aplique no ambiente de destino a migração `20261214151451_bid_resumo.sql`, que instala o histórico, a revisão e as funções de crédito. Configure `OPENAI_API_KEY` e `SUPABASE_SERVICE_ROLE_KEY` apenas no servidor. Para acompanhar a liberação, consulte os estados das execuções e a cobertura armazenada nas versões publicadas de `bid_resumo_runs`.

Para conferir a leitura documental com um modelo simulado, rode `node --import tsx --test tests/resumo-bid.test.ts`. Para verificar as regras no PostgreSQL, rode `psql -d bid_resumo_test -f tests/resumo-bid-db.sql` em um cluster local descartável com um banco vazio chamado `bid_resumo_test`.
