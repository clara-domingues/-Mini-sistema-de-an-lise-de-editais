-- Encargos e composição salarial na CCT (FGTS, INSS, 13º, férias, etc.)
-- Valores default típicos BR; cada CCT/tenant pode sobrescrever.

alter table public.collective_agreements
  add column if not exists encargos jsonb not null default '{
    "fgts_pct": 8,
    "inss_patronal_pct": 20,
    "rat_pct": 3,
    "terceiros_pct": 5.8,
    "decimo_terceiro_pct": 8.33,
    "ferias_pct": 8.33,
    "terco_ferias_pct": 2.78,
    "aviso_previo_pct": 1.39,
    "outros_pct": 0,
    "outros_descricao": ""
  }'::jsonb;

comment on column public.collective_agreements.encargos is
  'Encargos e provisões da composição salarial ligados à CCT/região (FGTS, INSS, 13º, férias, RAT, etc.).';
