-- Intraday short selling, bracket orders, trailing stops and a trade journal.

-- an intraday position can be short (negative); delivery and takeover stakes never are
alter table public.market_positions drop constraint market_positions_qty_check;
alter table public.market_positions add constraint market_positions_qty_check check (qty > 0 or (product = 'MIS' and qty < 0));

alter table public.market_orders
  add column trail int check (trail > 0),               -- trailing stop: how far behind the price it follows, paise
  add column stop_price int check (stop_price > 0),     -- bracket: stop-loss placed when this entry fills
  add column target_price int check (target_price > 0), -- bracket: target placed when this entry fills
  add column pnl bigint;                                -- profit or loss realised by this fill, before charges

-- market_commit also saves the new order columns; a stop or target shrinks after a partial exit, and a trailing stop's price and last checked time move as it trails
create or replace function public.market_commit(p_user uuid, p_version integer, p_account jsonb, p_positions jsonb, p_order_updates jsonb, p_new_orders jsonb, p_ledger jsonb, p_snapshots jsonb, p_ipo jsonb DEFAULT '[]'::jsonb, p_fo_positions jsonb DEFAULT '[]'::jsonb, p_fo_trades jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r jsonb;
  v_id bigint;
  v_ids jsonb := '{}';
begin
  update public.market_accounts set
    cash = (p_account->>'cash')::bigint, loan = (p_account->>'loan')::bigint,
    opened_day = (p_account->>'opened_day')::int, settled_day = (p_account->>'settled_day')::int,
    resets = (p_account->>'resets')::int, reset_day = (p_account->>'reset_day')::int,
    liquidated_day = (p_account->>'liquidated_day')::int, fund = coalesce((p_account->>'fund')::bigint, fund), version = version + 1
  where user_id = p_user and version = p_version;
  if not found then return null; end if;

  delete from public.market_positions where user_id = p_user;
  insert into public.market_positions (user_id, instrument_id, product, qty, avg_price)
    select p_user, x.instrument_id, x.product, x.qty, x.avg_price
    from jsonb_to_recordset(p_positions) as x(instrument_id smallint, product text, qty int, avg_price numeric);

  update public.market_orders o set status = x.status, fill_price = x.fill_price, filled_minute = x.filled_minute, charges = x.charges, reason = x.reason,
      pnl = x.pnl, limit_price = x.limit_price, day = x.day, minute = x.minute, qty = x.qty
    from jsonb_to_recordset(p_order_updates) as x(id bigint, status text, fill_price int, filled_minute numeric, charges bigint, reason text, pnl bigint, limit_price int, day int, minute numeric, qty int)
    where o.id = x.id and o.user_id = p_user;

  for r in select * from jsonb_array_elements(p_new_orders) loop
    insert into public.market_orders (user_id, instrument_id, side, product, type, qty, limit_price, status, day, minute, fill_price, filled_minute, charges, reason, trail, stop_price, target_price, pnl)
    values (p_user, (r->>'instrument_id')::smallint, r->>'side', r->>'product', r->>'type', (r->>'qty')::int, (r->>'limit_price')::int, r->>'status',
            (r->>'day')::int, (r->>'minute')::numeric, (r->>'fill_price')::int, (r->>'filled_minute')::numeric, (r->>'charges')::bigint, r->>'reason',
            (r->>'trail')::int, (r->>'stop_price')::int, (r->>'target_price')::int, (r->>'pnl')::bigint)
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
end $function$;
