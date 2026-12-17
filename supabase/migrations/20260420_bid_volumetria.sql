-- Pendência #4 — volumetria formal por bid (gerar → editar → confirmar).

create table if not exists public.bid_volumetria (
  bid_id uuid primary key references public.bids (id) on delete cascade,
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  status text not null default 'draft'
    check (status in ('draft', 'confirmed')),
  linhas jsonb not null default '[]'::jsonb,
  source text not null default 'dimensionamento'
    check (source in ('dimensionamento', 'params', 'manual', 'import')),
  notes text,
  confirmed_at timestamptz,
  confirmed_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bid_volumetria_tenant_idx
  on public.bid_volumetria (tenant_id);

create index if not exists bid_volumetria_status_idx
  on public.bid_volumetria (tenant_id, status);

comment on table public.bid_volumetria is
  'Volumetria conferida do bid (função/local/escala/qtd). Planilha aberta deve preferir status=confirmed.';

drop trigger if exists bid_volumetria_set_updated_at on public.bid_volumetria;
create trigger bid_volumetria_set_updated_at
  before update on public.bid_volumetria
  for each row execute function public.set_updated_at();

alter table public.bid_volumetria enable row level security;

drop policy if exists bid_volumetria_select on public.bid_volumetria;
create policy bid_volumetria_select
  on public.bid_volumetria for select to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

drop policy if exists bid_volumetria_insert on public.bid_volumetria;
create policy bid_volumetria_insert
  on public.bid_volumetria for insert to authenticated
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists bid_volumetria_update on public.bid_volumetria;
create policy bid_volumetria_update
  on public.bid_volumetria for update to authenticated
  using (tenant_id in (select public.user_tenant_ids()))
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists bid_volumetria_delete on public.bid_volumetria;
create policy bid_volumetria_delete
  on public.bid_volumetria for delete to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

grant select, insert, update, delete on public.bid_volumetria to authenticated;
