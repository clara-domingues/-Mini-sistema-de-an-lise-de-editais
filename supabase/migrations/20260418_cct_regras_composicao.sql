-- Regras de composição salarial na CCT (fonte da verdade).
-- Ex.: adicional noturno, periculosidade/insalubridade por padrão de função.

alter table public.collective_agreements
  add column if not exists regras_composicao jsonb not null default '{}'::jsonb;

comment on column public.collective_agreements.regras_composicao is
  'Regras de composição: noturno, periculosidade/insalubridade por função/escala. Consumidas pelo gerador de planilha aberta.';
