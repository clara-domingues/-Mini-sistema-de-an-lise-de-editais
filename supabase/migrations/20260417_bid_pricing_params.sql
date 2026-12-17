-- Parâmetros comerciais/laborais estruturados por bid (extraídos pela IA, confirmáveis).

create table if not exists public.bid_pricing_params (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  bid_id uuid not null references public.bids (id) on delete cascade,
  status text not null default 'suggested'
    check (status in ('suggested', 'confirmed', 'edited')),
  cct_id uuid references public.collective_agreements (id) on delete set null,
  uf char(2),
  city text,
  categoria text,
  sindicato text,
  piso_mensal numeric(14, 2),
  beneficios jsonb not null default '{}'::jsonb,
  encargos jsonb not null default '{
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
  }'::jsonb,
  despesas_adm_pct numeric(8, 4),
  impostos_pct numeric(8, 4),
  lucro_pct numeric(8, 4),
  funcoes jsonb not null default '[]'::jsonb,
  evidence jsonb not null default '{}'::jsonb,
  notes text,
  source text not null default 'ia'
    check (source in ('ia', 'manual', 'cct', 'merged')),
  extracted_at timestamptz,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint bid_pricing_params_bid_key unique (bid_id)
);

create index if not exists bid_pricing_params_tenant_idx
  on public.bid_pricing_params (tenant_id);

create index if not exists bid_pricing_params_status_idx
  on public.bid_pricing_params (tenant_id, status);

comment on table public.bid_pricing_params is
  'Parâmetros de precificação/mão de obra extraídos e confirmados por bid.';

drop trigger if exists bid_pricing_params_set_updated_at on public.bid_pricing_params;
create trigger bid_pricing_params_set_updated_at
  before update on public.bid_pricing_params
  for each row execute function public.set_updated_at();

alter table public.bid_pricing_params enable row level security;

drop policy if exists bid_pricing_params_select on public.bid_pricing_params;
create policy bid_pricing_params_select
  on public.bid_pricing_params for select to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

drop policy if exists bid_pricing_params_insert on public.bid_pricing_params;
create policy bid_pricing_params_insert
  on public.bid_pricing_params for insert to authenticated
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists bid_pricing_params_update on public.bid_pricing_params;
create policy bid_pricing_params_update
  on public.bid_pricing_params for update to authenticated
  using (tenant_id in (select public.user_tenant_ids()))
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists bid_pricing_params_delete on public.bid_pricing_params;
create policy bid_pricing_params_delete
  on public.bid_pricing_params for delete to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

grant select, insert, update, delete on public.bid_pricing_params to authenticated;
