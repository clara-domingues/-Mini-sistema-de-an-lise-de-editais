-- Pendência #6 — add-ons comerciais parametrizados por bid (não hardcoded Unimed).

alter table public.bid_pricing_params
  add column if not exists addons_comerciais jsonb not null default '{}'::jsonb;

comment on column public.bid_pricing_params.addons_comerciais is
  'Add-ons comerciais do bid: reserva/equipamentos/escopo (R$/mês ou R$/posto) + linhas manuais. Não compensam erro de MO.';
