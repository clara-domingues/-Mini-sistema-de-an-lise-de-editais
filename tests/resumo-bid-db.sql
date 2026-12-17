\set ON_ERROR_STOP on

-- Use apenas em um PostgreSQL local descartável, sem o schema da aplicação.
begin;
do $$ begin
  if current_database() <> 'bid_resumo_test' or to_regclass('public.bids') is not null then
    raise exception 'O teste exige um banco descartável vazio chamado bid_resumo_test.';
  end if;
end $$;

create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, service_role;

create table public.tenants (id uuid primary key);
create table public.bids (id uuid primary key, tenant_id uuid not null references public.tenants(id));
create table public.tenant_members (tenant_id uuid not null, user_id uuid not null);
create table public.tenant_ai_credits (tenant_id uuid primary key, credits_balance numeric not null, updated_at timestamptz);
create function public.user_tenant_ids() returns setof uuid language sql stable security definer set search_path = '' as
  $$ select tenant_id from public.tenant_members where user_id = auth.uid() $$;
grant select on public.bids to authenticated;
grant select, update on public.bids, public.tenant_ai_credits to service_role;
grant select on public.tenant_members to service_role;

\ir ../supabase/migrations/20261214151451_bid_resumo.sql

insert into auth.users values ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002');
insert into public.tenants values ('10000000-0000-4000-8000-000000000001'), ('10000000-0000-4000-8000-000000000002');
insert into public.bids values ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001');
insert into public.tenant_members values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002');
insert into public.tenant_ai_credits values ('10000000-0000-4000-8000-000000000001', 1, now());

set local role service_role;
do $$
declare
  bid constant uuid := '20000000-0000-4000-8000-000000000001';
  tenant constant uuid := '10000000-0000-4000-8000-000000000001';
  membro constant uuid := '00000000-0000-4000-8000-000000000001';
  outro constant uuid := '00000000-0000-4000-8000-000000000002';
  pedido_a constant uuid := '30000000-0000-4000-8000-000000000001';
  pedido_b constant uuid := '30000000-0000-4000-8000-000000000002';
  pedido_c constant uuid := '30000000-0000-4000-8000-000000000003';
  pedido_d constant uuid := '30000000-0000-4000-8000-000000000004';
  retorno jsonb;
  geracao uuid;
begin
  retorno := public.claim_bid_resumo(bid, tenant, outro, pedido_a);
  if retorno->>'state' is distinct from 'forbidden' then raise exception 'Geração escapou do limite da empresa: %', retorno; end if;

  retorno := public.claim_bid_resumo(bid, tenant, membro, pedido_a, true);
  if retorno->>'state' is distinct from 'claimed' then raise exception 'Falha ao iniciar: %', retorno; end if;
  geracao := (retorno->>'id')::uuid;

  retorno := public.claim_bid_resumo(bid, tenant, membro, pedido_b);
  if retorno->>'state' is distinct from 'running' or (retorno->>'id')::uuid is distinct from geracao then
    raise exception 'Segundo pedido deve acompanhar o primeiro: %', retorno;
  end if;

  retorno := public.publish_bid_resumo(geracao, '{"estado":"parcial"}', 'assinatura-ficticia');
  if retorno->>'state' is distinct from 'published' then raise exception 'Falha ao publicar: %', retorno; end if;

  retorno := public.claim_bid_resumo(bid, tenant, membro, pedido_b);
  if retorno->>'state' is distinct from 'published' or (retorno->>'id')::uuid is distinct from geracao then
    raise exception 'Reenvio do segundo pedido perdeu o vínculo: %', retorno;
  end if;

  retorno := public.publish_bid_resumo(geracao, '{"estado":"completo"}', 'outra-assinatura');
  if retorno->>'state' is distinct from 'published'
    or (select package_signature from public.bid_resumo_runs where id = geracao) is distinct from 'assinatura-ficticia'
    or (select credits_balance from public.tenant_ai_credits where tenant_id = tenant) is distinct from 0::numeric then
    raise exception 'Reenvio alterou a publicação ou debitou de novo: %', retorno;
  end if;

  retorno := public.claim_bid_resumo(bid, tenant, membro, pedido_c, true);
  if retorno->>'state' is distinct from 'published' then raise exception 'Retorno automático disparou nova geração: %', retorno; end if;

  retorno := public.claim_bid_resumo(bid, tenant, membro, pedido_d);
  if retorno->>'state' is distinct from 'no_credit' then raise exception 'Geração iniciada sem crédito: %', retorno; end if;

  update public.tenant_ai_credits set credits_balance = 1 where tenant_id = tenant;
  retorno := public.claim_bid_resumo(bid, tenant, membro, pedido_d);
  if retorno->>'state' is distinct from 'claimed' then raise exception 'Falha no segundo início: %', retorno; end if;
  update public.tenant_ai_credits set credits_balance = 0 where tenant_id = tenant;
  retorno := public.publish_bid_resumo((retorno->>'id')::uuid, '{"estado":"completo"}', 'sem-saldo');
  if retorno->>'state' is distinct from 'no_credit'
    or (select count(*) from public.bid_resumo_runs where status = 'published') <> 1 then
    raise exception 'Falta de saldo na publicação alterou o histórico: %', retorno;
  end if;
  update public.tenant_ai_credits set credits_balance = 1 where tenant_id = tenant;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
do $$ begin
  if exists (select 1 from public.bid_resumo_runs) then raise exception 'Outra empresa leu o resumo.'; end if;
  if has_function_privilege('public.publish_bid_resumo(uuid,jsonb,text)', 'execute') then raise exception 'Cliente pode publicar resumo.'; end if;
  if public.debit_tenant_ai_credit('10000000-0000-4000-8000-000000000001') then raise exception 'Outra empresa alcançou o saldo.'; end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$ begin
  if (select count(*) from public.bid_resumo_runs where status = 'published') <> 1 then raise exception 'A empresa não consegue consultar sua publicação.'; end if;
  if not public.debit_tenant_ai_credit('10000000-0000-4000-8000-000000000001') then raise exception 'O débito autorizado falhou.'; end if;
  if public.debit_tenant_ai_credit('10000000-0000-4000-8000-000000000001') then raise exception 'O débito se repetiu com saldo vazio.'; end if;
end $$;

\if :{?preparar_concorrencia}
  reset role;
  insert into public.bids values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001');
  update public.tenant_ai_credits set credits_balance = 2;
  commit;
\else
  rollback;
\endif
