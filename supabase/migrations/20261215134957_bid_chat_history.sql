create table public.bid_chat_turns (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  bid_id uuid not null references public.bids(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  question text not null check (char_length(question) between 1 and 8000 and btrim(question) <> ''),
  answer text,
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  created_at timestamptz not null default clock_timestamp(),
  unique (tenant_id, bid_id, user_id, request_id),
  check (
    (status = 'completed' and answer is not null
      and char_length(answer) <= 32000 and btrim(answer) <> '')
    or (status <> 'completed' and answer is null)
  )
);

create index bid_chat_turns_history on public.bid_chat_turns (tenant_id, bid_id, user_id, id desc);
create index bid_chat_turns_bid on public.bid_chat_turns (bid_id);
create index bid_chat_turns_user on public.bid_chat_turns (user_id);

alter table public.bid_chat_turns enable row level security;

create policy bid_chat_turns_read_own on public.bid_chat_turns
  for select to authenticated
  using (
    user_id = (select auth.uid())
    and tenant_id in (select public.user_tenant_ids())
    and exists (
      select 1 from public.bids as bid
      where bid.id = bid_chat_turns.bid_id and bid.tenant_id = bid_chat_turns.tenant_id
    )
  );

revoke all on public.bid_chat_turns from public, anon, authenticated, service_role;
grant select on public.bid_chat_turns to authenticated;
grant select, insert, update on public.bid_chat_turns to service_role;

create function public.claim_bid_chat_turn(
  p_bid_id uuid,
  p_tenant_id uuid,
  p_user_id uuid,
  p_request_id uuid,
  p_question text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_turn public.bid_chat_turns%rowtype;
begin
  if p_request_id is null or not exists (
    select 1 from public.tenant_members as member
    where member.tenant_id = p_tenant_id and member.user_id = p_user_id
  ) or not exists (
    select 1 from public.bids as bid
    where bid.id = p_bid_id and bid.tenant_id = p_tenant_id
  ) then
    return jsonb_build_object('state', 'forbidden');
  end if;

  if p_question is null or char_length(p_question) not between 1 and 8000 or btrim(p_question) = '' then
    raise exception using errcode = '22023', message = 'Pergunta inválida.';
  end if;

  -- A nova tentativa do mesmo envio lê o resultado sem debitar outro crédito.
  perform pg_advisory_xact_lock(hashtextextended(
    'bid-chat/' || p_tenant_id::text || '/' || p_bid_id::text || '/' || p_user_id::text, 0
  ));

  select turn.* into v_turn
    from public.bid_chat_turns as turn
    where turn.tenant_id = p_tenant_id and turn.bid_id = p_bid_id
      and turn.user_id = p_user_id and turn.request_id = p_request_id;

  if found then
    if v_turn.question <> p_question then
      return jsonb_build_object('state', 'conflict');
    end if;

    -- Uma execução interrompida pode ter encerrado sem atualizar o histórico.
    if v_turn.status = 'running' and v_turn.created_at <= clock_timestamp() - interval '330 seconds' then
      update public.bid_chat_turns set status = 'failed'
        where id = v_turn.id and status = 'running';
      select turn.* into v_turn from public.bid_chat_turns as turn where turn.id = v_turn.id;
    end if;

    return jsonb_build_object('state', v_turn.status, 'id', v_turn.id, 'answer', v_turn.answer);
  end if;

  update public.tenant_ai_credits
     set credits_balance = credits_balance - 1,
         updated_at = clock_timestamp()
   where tenant_id = p_tenant_id and credits_balance >= 1;

  if not found then
    return jsonb_build_object('state', 'no_credit');
  end if;

  insert into public.bid_chat_turns (tenant_id, bid_id, user_id, request_id, question)
  values (p_tenant_id, p_bid_id, p_user_id, p_request_id, p_question)
  returning * into v_turn;

  return jsonb_build_object('state', 'claimed', 'id', v_turn.id);
end;
$$;

revoke all on function public.claim_bid_chat_turn(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_bid_chat_turn(uuid, uuid, uuid, uuid, text) to service_role;
