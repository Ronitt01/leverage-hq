-- Market replay stages 3 and 4: futures and options. Contracts are keys like FUT:0:2420 or CE:3:2420:145000
-- (kind:underlying:expiry day:strike in paise); underlying 0 is Leverage 100. Prices are worked out on the
-- server from the replayed underlying, so there is no contract table.

create table public.market_fo_positions (
  user_id uuid not null references public.market_accounts on delete cascade,
  contract text not null,
  qty int not null check (qty <> 0),   -- units, negative when short
  lot int not null check (lot > 0),
  avg_price bigint not null,            -- paise per unit
  mark bigint not null,                 -- futures: last settlement price (daily mark-to-market)
  primary key (user_id, contract)
);

create table public.market_fo_trades (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.market_accounts on delete cascade,
  contract text not null,
  side text not null check (side in ('buy', 'sell')),
  qty int not null check (qty > 0),
  lot int not null,
  price bigint not null,
  charges bigint not null default 0,
  day int not null,
  minute numeric not null,
  reason text,                          -- null, 'expiry' or 'liquidation'
  shared_message_id uuid references public.messages on delete set null,
  created_at timestamptz not null default now()
);
create index market_fo_trades_user on public.market_fo_trades (user_id, id desc);

alter table public.market_fo_positions enable row level security;
alter table public.market_fo_trades enable row level security;
create policy "own fo positions" on public.market_fo_positions for select to authenticated using (user_id = auth.uid());
create policy "own fo trades" on public.market_fo_trades for select to authenticated using (user_id = auth.uid());
revoke insert, update, delete on public.market_fo_positions, public.market_fo_trades from authenticated, anon;
revoke all on public.market_fo_positions, public.market_fo_trades from anon;

-- market_commit gains the account's futures and options, saved in the same transaction.
drop function if exists public.market_commit(uuid, int, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb);
create function public.market_commit(
  p_user uuid, p_version int, p_account jsonb, p_positions jsonb, p_order_updates jsonb, p_new_orders jsonb, p_ledger jsonb, p_snapshots jsonb,
  p_ipo jsonb default '[]', p_fo_positions jsonb default '[]', p_fo_trades jsonb default '[]'
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r jsonb;
  v_id bigint;
  v_ids jsonb := '{}';
begin
  update public.market_accounts set
    cash = (p_account->>'cash')::bigint, loan = (p_account->>'loan')::bigint,
    opened_day = (p_account->>'opened_day')::int, settled_day = (p_account->>'settled_day')::int,
    resets = (p_account->>'resets')::int, reset_day = (p_account->>'reset_day')::int,
    liquidated_day = (p_account->>'liquidated_day')::int, version = version + 1
  where user_id = p_user and version = p_version;
  if not found then return null; end if;

  delete from public.market_positions where user_id = p_user;
  insert into public.market_positions (user_id, instrument_id, product, qty, avg_price)
    select p_user, x.instrument_id, x.product, x.qty, x.avg_price
    from jsonb_to_recordset(p_positions) as x(instrument_id smallint, product text, qty int, avg_price numeric);

  update public.market_orders o set status = x.status, fill_price = x.fill_price, filled_minute = x.filled_minute, charges = x.charges, reason = x.reason
    from jsonb_to_recordset(p_order_updates) as x(id bigint, status text, fill_price int, filled_minute numeric, charges bigint, reason text)
    where o.id = x.id and o.user_id = p_user;

  for r in select * from jsonb_array_elements(p_new_orders) loop
    insert into public.market_orders (user_id, instrument_id, side, product, type, qty, limit_price, status, day, minute, fill_price, filled_minute, charges, reason)
    values (p_user, (r->>'instrument_id')::smallint, r->>'side', r->>'product', r->>'type', (r->>'qty')::int, (r->>'limit_price')::int, r->>'status',
            (r->>'day')::int, (r->>'minute')::numeric, (r->>'fill_price')::int, (r->>'filled_minute')::numeric, (r->>'charges')::bigint, r->>'reason')
    returning id into v_id;
    v_ids := v_ids || jsonb_build_object(r->>'ref', v_id);
  end loop;

  insert into public.market_ledger (user_id, day, kind, amount, loan_change, note, order_id)
    select p_user, x.day, x.kind, x.amount, coalesce(x.loan_change, 0), coalesce(x.note, ''), coalesce(x.order_id, (v_ids->>x.order_ref)::bigint)
    from jsonb_to_recordset(p_ledger) as x(day int, kind text, amount bigint, loan_change bigint, note text, order_id bigint, order_ref text);

  insert into public.market_snapshots (user_id, day, net_worth)
    select p_user, x.day, x.net_worth from jsonb_to_recordset(p_snapshots) as x(day int, net_worth bigint)
  on conflict (user_id, day) do update set net_worth = excluded.net_worth;

  -- a new or changed application can't land after the draw has run
  if exists (select 1 from jsonb_to_recordset(p_ipo) as x(instrument_id smallint, status text)
             join public.market_ipos i using (instrument_id) where x.status = 'applied' and i.allotted) then
    raise exception 'Applications for this IPO have closed.';
  end if;
  insert into public.market_ipo_applications (user_id, instrument_id, lots, amount, applied_day, status)
    select p_user, x.instrument_id, x.lots, x.amount, x.applied_day, x.status
    from jsonb_to_recordset(p_ipo) as x(instrument_id smallint, lots int, amount bigint, applied_day int, status text)
  on conflict (user_id, instrument_id) do update   -- allotted_lots is the draw's, never the account's
    set lots = excluded.lots, amount = excluded.amount, applied_day = excluded.applied_day, status = excluded.status,
        allotted_lots = case when excluded.status = 'applied' then null else public.market_ipo_applications.allotted_lots end;

  delete from public.market_fo_positions where user_id = p_user;
  insert into public.market_fo_positions (user_id, contract, qty, lot, avg_price, mark)
    select p_user, x.contract, x.qty, x.lot, x.avg_price, x.mark
    from jsonb_to_recordset(p_fo_positions) as x(contract text, qty int, lot int, avg_price bigint, mark bigint);
  insert into public.market_fo_trades (user_id, contract, side, qty, lot, price, charges, day, minute, reason)
    select p_user, x.contract, x.side, x.qty, x.lot, x.price, x.charges, x.day, x.minute, x.reason
    from jsonb_to_recordset(p_fo_trades) as x(contract text, side text, qty int, lot int, price bigint, charges bigint, day int, minute numeric, reason text);

  return v_ids;
end $$;

revoke all on function public.market_commit from public, anon, authenticated;
grant execute on function public.market_commit to service_role;
