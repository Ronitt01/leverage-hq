-- Market games: takeovers, the weekly deal room and tycoon seasons. All server-only: RLS on, no policies.

-- Takeovers: who controlled each company, and from which replay day. A row covers days from_day <= d < to_day.
create table public.market_control (
  instrument_id smallint not null references public.market_instruments on delete cascade,
  user_id uuid not null references public.market_accounts on delete cascade,
  from_day int not null,
  to_day int,
  primary key (instrument_id, from_day, user_id)
);
create unique index market_control_open on public.market_control (instrument_id) where to_day is null;
create index on public.market_control (user_id);

-- Re-decides who controls a company after its holdings change: the single largest delivery holder with at least p_min
-- shares. Serialised per company, so two trades at once can't both write a controller.
create function public.market_control_sync(p_instrument smallint, p_day int, p_min int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_top uuid; v_qty int; v_next int; v_cur uuid;
begin
  perform pg_advisory_xact_lock(7001, p_instrument);
  select user_id, qty into v_top, v_qty from public.market_positions
    where instrument_id = p_instrument and product = 'CNC' order by qty desc limit 1;
  select qty into v_next from public.market_positions
    where instrument_id = p_instrument and product = 'CNC' and user_id <> v_top order by qty desc limit 1;
  if v_top is null or v_qty < p_min or v_qty = coalesce(v_next, 0) then v_top := null; end if;
  select user_id into v_cur from public.market_control where instrument_id = p_instrument and to_day is null;
  if v_cur is not distinct from v_top then return; end if;
  update public.market_control set to_day = p_day where instrument_id = p_instrument and to_day is null;
  if v_top is not null then
    insert into public.market_control (instrument_id, user_id, from_day) values (p_instrument, v_top, p_day)
      on conflict (instrument_id, from_day, user_id) do update set to_day = null;
  end if;
end $$;
revoke all on function public.market_control_sync from public, anon, authenticated;
grant execute on function public.market_control_sync to service_role;

-- Deal room: one unnamed company a week (keyed by the Monday of the IST week) and one sealed bid per member.
create table public.market_deals (
  week date primary key,
  deal jsonb not null,
  created_at timestamptz not null default now()
);
create table public.market_deal_bids (
  week date not null references public.market_deals on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  price numeric(6, 1) not null check (price between 50 and 200), -- % of today's value
  debt int not null check (debt in (0, 25, 50, 75)),               -- % of the price borrowed
  updated_at timestamptz not null default now(),
  primary key (week, user_id)
);

-- Tycoon seasons: groups claim a sector before the season starts and are ranked on their members' P&L in it.
create table public.tycoon_seasons (
  id bigint generated always as identity primary key,
  name text not null check (char_length(name) between 2 and 60),
  start_day int not null check (start_day >= 1),
  end_day int not null,
  created_at timestamptz not null default now(),
  check (end_day > start_day)
);
create table public.tycoon_picks (
  season_id bigint not null references public.tycoon_seasons on delete cascade,
  group_id uuid not null references public.groups on delete cascade,
  sector text not null,
  picked_by uuid references public.profiles on delete set null,
  picked_at timestamptz not null default now(),
  primary key (season_id, group_id),
  unique (season_id, sector)
);

alter table public.market_control enable row level security;
alter table public.market_deals enable row level security;
alter table public.market_deal_bids enable row level security;
alter table public.tycoon_seasons enable row level security;
alter table public.tycoon_picks enable row level security;
revoke all on public.market_control, public.market_deals, public.market_deal_bids, public.tycoon_seasons, public.tycoon_picks from anon, authenticated;
grant select, insert, update, delete on public.market_control, public.market_deals, public.market_deal_bids, public.tycoon_seasons, public.tycoon_picks to service_role;

-- Takeover fund: a second pot of ₹10 crore per member, only for takeover stakes (product HOLD) and the deal room.
-- The ₹10 lakh trading account (cash, CNC, MIS, F&O) and its leaderboard never see it.
alter table public.market_accounts add column fund bigint not null default 10000000000;
alter table public.market_positions drop constraint market_positions_product_check;
alter table public.market_positions add constraint market_positions_product_check check (product in ('CNC', 'MIS', 'HOLD'));
alter table public.market_orders drop constraint market_orders_product_check;
alter table public.market_orders add constraint market_orders_product_check check (product in ('CNC', 'MIS', 'HOLD'));
alter table public.market_deals add column settled boolean not null default false;

-- control is decided by takeover shares only
create or replace function public.market_control_sync(p_instrument smallint, p_day int, p_min int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_top uuid; v_qty int; v_next int; v_cur uuid;
begin
  perform pg_advisory_xact_lock(7001, p_instrument);
  select user_id, qty into v_top, v_qty from public.market_positions
    where instrument_id = p_instrument and product = 'HOLD' order by qty desc limit 1;
  select qty into v_next from public.market_positions
    where instrument_id = p_instrument and product = 'HOLD' and user_id <> v_top order by qty desc limit 1;
  if v_top is null or v_qty < p_min or v_qty = coalesce(v_next, 0) then v_top := null; end if;
  select user_id into v_cur from public.market_control where instrument_id = p_instrument and to_day is null;
  if v_cur is not distinct from v_top then return; end if;
  update public.market_control set to_day = p_day where instrument_id = p_instrument and to_day is null;
  if v_top is not null then
    insert into public.market_control (instrument_id, user_id, from_day) values (p_instrument, v_top, p_day)
      on conflict (instrument_id, from_day, user_id) do update set to_day = null;
  end if;
end $$;

-- market_commit also saves the fund (same body as before plus one column)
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
end $function$;
