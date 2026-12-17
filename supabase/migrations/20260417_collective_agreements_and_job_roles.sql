-- Cadastro de CCT (convenções coletivas) + cargos/kits (job_roles / job_role_items)
-- Execute no SQL Editor do Supabase (projeto BidMaster) ou via CLI.

-- ---------------------------------------------------------------------------
-- Helper: membership do tenant autenticado
-- ---------------------------------------------------------------------------
create or replace function public.user_tenant_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select tenant_id
  from public.tenant_members
  where user_id = (select auth.uid());
$$;

revoke all on function public.user_tenant_ids() from public;
grant execute on function public.user_tenant_ids() to authenticated;

-- ---------------------------------------------------------------------------
-- CCT / convenções coletivas
-- ---------------------------------------------------------------------------
create table if not exists public.collective_agreements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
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
  vigencia_inicio date,
  vigencia_fim date,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint collective_agreements_tenant_name_key unique (tenant_id, name)
);

create index if not exists collective_agreements_tenant_idx
  on public.collective_agreements (tenant_id);

create index if not exists collective_agreements_tenant_uf_idx
  on public.collective_agreements (tenant_id, uf);

comment on table public.collective_agreements is
  'Convenções coletivas de trabalho (CCT): piso, benefícios e vigência por UF/categoria.';

comment on column public.collective_agreements.beneficios is
  'Benefícios flexíveis, ex.: {"vt":220,"vr":35,"va":0,"plano_saude":0,"outros":""}';

-- ---------------------------------------------------------------------------
-- Cargos (funções) e kits de itens
-- ---------------------------------------------------------------------------
create table if not exists public.job_roles (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  nome text not null,
  escala text,
  insalubridade_pct numeric(8, 2) not null default 0,
  periculosidade_pct numeric(8, 2) not null default 0,
  cct_id uuid references public.collective_agreements (id) on delete set null,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint job_roles_tenant_nome_key unique (tenant_id, nome)
);

-- Se a tabela já existia (script de import), garante colunas novas
alter table public.job_roles
  add column if not exists cct_id uuid references public.collective_agreements (id) on delete set null;

alter table public.job_roles
  add column if not exists notes text;

alter table public.job_roles
  add column if not exists active boolean not null default true;

alter table public.job_roles
  add column if not exists created_at timestamptz not null default now();

alter table public.job_roles
  add column if not exists updated_at timestamptz not null default now();

alter table public.job_roles
  add column if not exists escala text;

alter table public.job_roles
  add column if not exists insalubridade_pct numeric(8, 2) not null default 0;

alter table public.job_roles
  add column if not exists periculosidade_pct numeric(8, 2) not null default 0;

create index if not exists job_roles_tenant_idx
  on public.job_roles (tenant_id);

create index if not exists job_roles_cct_idx
  on public.job_roles (cct_id);

comment on table public.job_roles is
  'Cargos/funções com escala, adicionais e vínculo opcional a uma CCT.';

create table if not exists public.job_role_items (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.job_roles (id) on delete cascade,
  item_id uuid not null references public.catalog_items (id) on delete cascade,
  quantidade_padrao numeric(14, 4) not null default 1,
  preco_override numeric(14, 4),
  depreciacao_override numeric(14, 4),
  created_at timestamptz not null default now(),
  constraint job_role_items_role_item_key unique (role_id, item_id)
);

create index if not exists job_role_items_role_idx
  on public.job_role_items (role_id);

create index if not exists job_role_items_item_idx
  on public.job_role_items (item_id);

comment on table public.job_role_items is
  'Kit do cargo: itens do catálogo (EPI, exame, treinamento, etc.) com quantidade e overrides.';

-- Garante uniques se as tabelas já existiam sem constraint (import script)
do $$
begin
  alter table public.job_roles
    add constraint job_roles_tenant_nome_key unique (tenant_id, nome);
exception
  when duplicate_object then null;
  when duplicate_table then null;
end $$;

do $$
begin
  alter table public.job_role_items
    add constraint job_role_items_role_item_key unique (role_id, item_id);
exception
  when duplicate_object then null;
  when duplicate_table then null;
end $$;

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists collective_agreements_set_updated_at on public.collective_agreements;
create trigger collective_agreements_set_updated_at
  before update on public.collective_agreements
  for each row execute function public.set_updated_at();

drop trigger if exists job_roles_set_updated_at on public.job_roles;
create trigger job_roles_set_updated_at
  before update on public.job_roles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.collective_agreements enable row level security;
alter table public.job_roles enable row level security;
alter table public.job_role_items enable row level security;

drop policy if exists collective_agreements_select on public.collective_agreements;
create policy collective_agreements_select
  on public.collective_agreements for select to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

drop policy if exists collective_agreements_insert on public.collective_agreements;
create policy collective_agreements_insert
  on public.collective_agreements for insert to authenticated
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists collective_agreements_update on public.collective_agreements;
create policy collective_agreements_update
  on public.collective_agreements for update to authenticated
  using (tenant_id in (select public.user_tenant_ids()))
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists collective_agreements_delete on public.collective_agreements;
create policy collective_agreements_delete
  on public.collective_agreements for delete to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

drop policy if exists job_roles_select on public.job_roles;
create policy job_roles_select
  on public.job_roles for select to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

drop policy if exists job_roles_insert on public.job_roles;
create policy job_roles_insert
  on public.job_roles for insert to authenticated
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists job_roles_update on public.job_roles;
create policy job_roles_update
  on public.job_roles for update to authenticated
  using (tenant_id in (select public.user_tenant_ids()))
  with check (tenant_id in (select public.user_tenant_ids()));

drop policy if exists job_roles_delete on public.job_roles;
create policy job_roles_delete
  on public.job_roles for delete to authenticated
  using (tenant_id in (select public.user_tenant_ids()));

drop policy if exists job_role_items_select on public.job_role_items;
create policy job_role_items_select
  on public.job_role_items for select to authenticated
  using (
    exists (
      select 1 from public.job_roles jr
      where jr.id = job_role_items.role_id
        and jr.tenant_id in (select public.user_tenant_ids())
    )
  );

drop policy if exists job_role_items_insert on public.job_role_items;
create policy job_role_items_insert
  on public.job_role_items for insert to authenticated
  with check (
    exists (
      select 1 from public.job_roles jr
      where jr.id = job_role_items.role_id
        and jr.tenant_id in (select public.user_tenant_ids())
    )
  );

drop policy if exists job_role_items_update on public.job_role_items;
create policy job_role_items_update
  on public.job_role_items for update to authenticated
  using (
    exists (
      select 1 from public.job_roles jr
      where jr.id = job_role_items.role_id
        and jr.tenant_id in (select public.user_tenant_ids())
    )
  )
  with check (
    exists (
      select 1 from public.job_roles jr
      where jr.id = job_role_items.role_id
        and jr.tenant_id in (select public.user_tenant_ids())
    )
  );

drop policy if exists job_role_items_delete on public.job_role_items;
create policy job_role_items_delete
  on public.job_role_items for delete to authenticated
  using (
    exists (
      select 1 from public.job_roles jr
      where jr.id = job_role_items.role_id
        and jr.tenant_id in (select public.user_tenant_ids())
    )
  );

-- ---------------------------------------------------------------------------
-- Grants (Data API)
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on public.collective_agreements to authenticated;
grant select, insert, update, delete on public.job_roles to authenticated;
grant select, insert, update, delete on public.job_role_items to authenticated;
