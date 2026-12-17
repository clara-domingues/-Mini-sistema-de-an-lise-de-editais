create table public.bid_resumo_runs (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  bid_id uuid not null references public.bids(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  requested_by uuid references auth.users(id) on delete set null,
  status text not null default 'running'
    check (status in ('running', 'published', 'failed')),
  started_at timestamptz not null default now(),
  lease_expires_at timestamptz not null default (now() + interval '330 seconds'),
  finished_at timestamptz,
  error text,
  snapshot jsonb,
  package_signature text,
  unique (tenant_id, bid_id, request_id),
  check ((status = 'running') = (finished_at is null)),
  check (
    (status = 'published' and snapshot is not null
      and jsonb_typeof(snapshot) = 'object'
      and nullif(btrim(package_signature), '') is not null)
    or (status <> 'published' and snapshot is null and package_signature is null)
  )
);

create unique index bid_resumo_runs_one_running
  on public.bid_resumo_runs (bid_id) where status = 'running';

create index bid_resumo_runs_history
  on public.bid_resumo_runs (tenant_id, bid_id, started_at desc, id desc);

-- Um clique que entrou em uma geração existente mantém o mesmo resultado ao tentar novamente.
create table public.bid_resumo_request_aliases (
  tenant_id uuid not null,
  bid_id uuid not null,
  request_id uuid not null,
  run_id uuid not null references public.bid_resumo_runs(id) on delete cascade,
  primary key (tenant_id, bid_id, request_id)
);

create index bid_resumo_request_aliases_run
  on public.bid_resumo_request_aliases (run_id);

create table public.bid_resumo_reviews (
  bid_id uuid primary key references public.bids(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  review jsonb not null default '{}'::jsonb check (jsonb_typeof(review) = 'object'),
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision >= 1)
);

alter table public.bid_resumo_runs enable row level security;
alter table public.bid_resumo_reviews enable row level security;
alter table public.bid_resumo_request_aliases enable row level security;

create policy bid_resumo_runs_read on public.bid_resumo_runs
  for select to authenticated
  using (
    tenant_id in (select public.user_tenant_ids())
    and exists (
      select 1 from public.bids as bid
      where bid.id = bid_resumo_runs.bid_id and bid.tenant_id = bid_resumo_runs.tenant_id
    )
  );

create policy bid_resumo_reviews_read on public.bid_resumo_reviews
  for select to authenticated
  using (
    tenant_id in (select public.user_tenant_ids())
    and exists (
      select 1 from public.bids as bid
      where bid.id = bid_resumo_reviews.bid_id and bid.tenant_id = bid_resumo_reviews.tenant_id
    )
  );

revoke all on public.bid_resumo_runs, public.bid_resumo_reviews from public, anon, authenticated;
grant select on public.bid_resumo_runs, public.bid_resumo_reviews to authenticated;
grant select, insert, update on public.bid_resumo_runs, public.bid_resumo_reviews to service_role;
revoke all on public.bid_resumo_request_aliases from public, anon, authenticated, service_role;
grant select, insert on public.bid_resumo_request_aliases to service_role;

create function public.debit_tenant_ai_credit(p_tenant_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.tenant_members as member
    where member.tenant_id = p_tenant_id and member.user_id = (select auth.uid())
  ) then
    return false;
  end if;

  update public.tenant_ai_credits
     set credits_balance = credits_balance - 1,
         updated_at = clock_timestamp()
   where tenant_id = p_tenant_id and credits_balance >= 1;
  return found;
end;
$$;

revoke all on function public.debit_tenant_ai_credit(uuid) from public, anon, authenticated;
grant execute on function public.debit_tenant_ai_credit(uuid) to authenticated;

create function public.claim_bid_resumo(
  p_bid_id uuid,
  p_tenant_id uuid,
  p_user_id uuid,
  p_request_id uuid,
  p_automatico boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_run public.bid_resumo_runs%rowtype;
  v_now timestamptz;
begin
  if p_request_id is null or not exists (
    select 1 from public.tenant_members as member
    where member.tenant_id = p_tenant_id and member.user_id = p_user_id
  ) then
    return jsonb_build_object('state', 'forbidden');
  end if;

  -- Serializa decisões de geração para o mesmo BID, sem manter um lock durante a IA.
  perform 1 from public.bids as bid
    where bid.id = p_bid_id and bid.tenant_id = p_tenant_id
    for no key update;
  if not found then
    return jsonb_build_object('state', 'forbidden');
  end if;

  v_now := clock_timestamp();
  update public.bid_resumo_runs
     set status = 'failed', finished_at = v_now, error = 'A geração anterior expirou.'
   where bid_id = p_bid_id and tenant_id = p_tenant_id
     and status = 'running' and lease_expires_at <= v_now;

  select run.* into v_run
    from public.bid_resumo_runs as run
    left join public.bid_resumo_request_aliases as request_alias
      on request_alias.tenant_id = run.tenant_id and request_alias.bid_id = run.bid_id
      and request_alias.request_id = p_request_id and request_alias.run_id = run.id
    where run.bid_id = p_bid_id and run.tenant_id = p_tenant_id
      and (run.request_id = p_request_id or request_alias.run_id is not null
        or run.status = 'running' or p_automatico)
    order by (run.request_id = p_request_id or request_alias.run_id is not null) desc,
      (run.status = 'running') desc,
      run.started_at desc, run.id desc
    limit 1;

  if found then
    if v_run.request_id <> p_request_id then
      insert into public.bid_resumo_request_aliases (tenant_id, bid_id, request_id, run_id)
      values (p_tenant_id, p_bid_id, p_request_id, v_run.id)
      on conflict (tenant_id, bid_id, request_id) do nothing;
    end if;

    return jsonb_build_object('state', v_run.status, 'id', v_run.id, 'error', v_run.error);
  end if;

  if not exists (
    select 1 from public.tenant_ai_credits as credits
    where credits.tenant_id = p_tenant_id and credits.credits_balance >= 1
  ) then
    return jsonb_build_object('state', 'no_credit');
  end if;

  insert into public.bid_resumo_runs (request_id, tenant_id, bid_id, requested_by, started_at, lease_expires_at)
  values (p_request_id, p_tenant_id, p_bid_id, p_user_id, v_now, v_now + interval '330 seconds')
  returning * into v_run;

  return jsonb_build_object('state', 'claimed', 'id', v_run.id);
end;
$$;

revoke all on function public.claim_bid_resumo(uuid, uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_bid_resumo(uuid, uuid, uuid, uuid, boolean) to service_role;

create function public.publish_bid_resumo(
  p_run_id uuid,
  p_snapshot jsonb,
  p_package_signature text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_run public.bid_resumo_runs%rowtype;
  v_error text;
begin
  select run.* into v_run from public.bid_resumo_runs as run
    where run.id = p_run_id
    for update;

  if not found then
    return jsonb_build_object('state', 'failed', 'error', 'Geração não encontrada.');
  end if;

  if v_run.status <> 'running' then
    return jsonb_build_object('state', v_run.status, 'id', v_run.id, 'error', v_run.error);
  end if;

  if v_run.lease_expires_at <= clock_timestamp() then
    v_error := 'A geração expirou.';
    update public.bid_resumo_runs set status = 'failed', finished_at = clock_timestamp(), error = v_error
      where id = v_run.id;
    return jsonb_build_object('state', 'expired', 'id', v_run.id, 'error', v_error);
  end if;

  if jsonb_typeof(p_snapshot) is distinct from 'object'
    or nullif(btrim(p_package_signature), '') is null then
    v_error := 'Dados do resumo inválidos.';
    update public.bid_resumo_runs set status = 'failed', finished_at = clock_timestamp(), error = v_error
      where id = v_run.id;
    return jsonb_build_object('state', 'failed', 'id', v_run.id, 'error', v_error);
  end if;

  -- A atualização do saldo e a publicação são confirmadas no mesmo commit.
  update public.tenant_ai_credits
     set credits_balance = credits_balance - 1,
         updated_at = clock_timestamp()
   where tenant_id = v_run.tenant_id and credits_balance >= 1;

  if not found then
    v_error := 'Créditos de IA insuficientes para publicar o resumo.';
    update public.bid_resumo_runs set status = 'failed', finished_at = clock_timestamp(), error = v_error
      where id = v_run.id;
    return jsonb_build_object('state', 'no_credit', 'id', v_run.id, 'error', v_error);
  end if;

  update public.bid_resumo_runs
     set status = 'published', finished_at = clock_timestamp(),
         snapshot = p_snapshot, package_signature = p_package_signature
   where id = v_run.id;

  return jsonb_build_object('state', 'published', 'id', v_run.id);
end;
$$;

revoke all on function public.publish_bid_resumo(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.publish_bid_resumo(uuid, jsonb, text) to service_role;
