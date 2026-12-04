-- Market replay simulator (stage 1). Replaces the Alpaca Trading Lab.
-- Prices are integer paise, already disguised. Real names, multipliers and dates are never stored here.

drop table if exists public.reflections, public.club_orders, public.trade_theses, public.alpaca_connections cascade;
delete from public.app_settings where key in ('trading_enabled', 'stock_blocklist');

-- ---------------------------------------------------------------- market data
create table public.market_instruments (
  id smallint primary key,
  code text not null unique,
  name text not null,
  sector text not null,
  first_day int not null
);

create table public.market_daily (
  instrument_id smallint not null references public.market_instruments on delete cascade,
  day int not null,
  o int not null, h int not null, l int not null, c int not null,
  v bigint not null,
  primary key (instrument_id, day)
);
create index on public.market_daily (day);

-- Leverage 100, x100 (1000000 = 10,000.00)
create table public.market_index_daily (
  day int primary key,
  o bigint not null, h bigint not null, l bigint not null, c bigint not null
);

-- holders of parent_id at the end of day-1 receive ratio x child_id shares per share
create table public.market_actions (
  day int not null,
  kind text not null check (kind in ('demerger')),
  parent_id smallint not null references public.market_instruments,
  child_id smallint not null references public.market_instruments,
  ratio numeric not null check (ratio > 0),
  primary key (day, parent_id, child_id)
);

-- ---------------------------------------------------------------- replay clock
-- Four sim days per real day, in 3-hour slots from 09:00 to 21:00 IST.
-- Day d plays on anchor_date + floor((d - anchor_day) / 4) days, in slot (d - anchor_day) mod 4.
create table public.market_clock (
  id boolean primary key default true check (id),
  total_days int not null default 0,
  anchor_date date,
  anchor_day int,
  paused_day int,          -- while paused: the day the market stopped on
  paused_minute numeric,   -- sim minute it stopped at (375 = after the close)
  start_day int,           -- first day of the current run; earlier days are history and never replay
  updated_at timestamptz not null default now()
);
insert into public.market_clock (id) values (true);

-- real date each sim day was played on, and where it stopped if an admin paused it mid-day
create table public.market_day_log (
  day int primary key,
  played_on date not null,
  end_minute numeric not null default 375
);

-- last fully played day; mirrors src/lib/market/clock.ts
create function public.market_completed_day() returns int language sql stable security definer set search_path = '' as $$
  select case
    when c.anchor_date is null then 0
    when c.paused_day is not null then least(c.paused_day, c.total_days)
    else least(c.total_days, greatest(coalesce(c.start_day, 1) - 1,
      c.anchor_day + 4 * (t.ts::date - c.anchor_date) - 1
      + least(4, greatest(0, floor((extract(epoch from t.ts::time) / 60 - 540) / 180)::int))))
  end
  from public.market_clock c, (select now() at time zone 'Asia/Kolkata' as ts) t $$;

-- ---------------------------------------------------------------- member accounts (written only by the server)
create table public.market_accounts (
  user_id uuid primary key references public.profiles on delete cascade,
  cash bigint not null,
  loan bigint not null default 0,
  opened_day int not null,      -- start-of-day work (demergers) done up to here
  settled_day int not null,     -- end-of-day work (square-off, interest, snapshot) done up to here
  version int not null default 0,
  resets int not null default 0,
  reset_day int,
  liquidated_day int,
  created_at timestamptz not null default now()
);

create table public.market_positions (
  user_id uuid not null references public.market_accounts on delete cascade,
  instrument_id smallint not null references public.market_instruments,
  product text not null check (product in ('CNC', 'MIS')),
  qty int not null check (qty > 0),
  avg_price numeric(14, 2) not null,
  primary key (user_id, instrument_id, product)
);

create table public.market_orders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.market_accounts on delete cascade,
  instrument_id smallint not null references public.market_instruments,
  side text not null check (side in ('buy', 'sell')),
  product text not null check (product in ('CNC', 'MIS')),
  type text not null check (type in ('market', 'limit')),
  qty int not null check (qty > 0),
  limit_price int,
  status text not null check (status in ('open', 'filled', 'cancelled')),
  day int not null,
  minute numeric(7, 3) not null,
  fill_price int,
  filled_minute numeric(7, 3),
  charges bigint,
  reason text,                 -- square_off, liquidation, demerger, expired, cancelled
  shared_message_id uuid references public.messages on delete set null,
  created_at timestamptz not null default now()
);
create index on public.market_orders (user_id, id desc);

create table public.market_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.market_accounts on delete cascade,
  day int not null,
  kind text not null,          -- trade, interest, borrow, repay, demerger, reset
  amount bigint not null,      -- change to cash, paise
  loan_change bigint not null default 0,
  note text not null default '',
  order_id bigint references public.market_orders on delete set null,
  created_at timestamptz not null default now()
);
create index on public.market_ledger (user_id, id desc);

create table public.market_snapshots (
  user_id uuid not null references public.market_accounts on delete cascade,
  day int not null,
  net_worth bigint not null,
  primary key (user_id, day)
);

-- Applies one settled state atomically. Returns null if another request changed the account first.
create function public.market_commit(
  p_user uuid, p_version int, p_account jsonb, p_positions jsonb, p_order_updates jsonb, p_new_orders jsonb, p_ledger jsonb, p_snapshots jsonb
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

  return v_ids;
end $$;
revoke all on function public.market_commit from public, anon, authenticated;
grant execute on function public.market_commit to service_role;

-- ---------------------------------------------------------------- access
alter table public.market_instruments enable row level security;
alter table public.market_daily enable row level security;
alter table public.market_index_daily enable row level security;
alter table public.market_actions enable row level security;
alter table public.market_clock enable row level security;
alter table public.market_day_log enable row level security;
alter table public.market_accounts enable row level security;
alter table public.market_positions enable row level security;
alter table public.market_orders enable row level security;
alter table public.market_ledger enable row level security;
alter table public.market_snapshots enable row level security;

-- a stock is visible from its listing day; earlier, its name would hint at the timeline
create policy "members read listed instruments" on public.market_instruments for select to authenticated using (public.is_active() and first_day <= public.market_completed_day() + 1);
-- the future stays hidden: only days that have finished playing
create policy "played days only" on public.market_daily for select to authenticated using (public.is_active() and day <= public.market_completed_day());
create policy "played days only" on public.market_index_daily for select to authenticated using (public.is_active() and day <= public.market_completed_day());
create policy "played days only" on public.market_actions for select to authenticated using (public.is_active() and day <= public.market_completed_day() + 1);
create policy "members read clock" on public.market_clock for select to authenticated using (public.is_active());
create policy "members read day log" on public.market_day_log for select to authenticated using (public.is_active());
-- trades are private: members see only their own account
create policy "own account" on public.market_accounts for select to authenticated using (user_id = auth.uid());
create policy "own positions" on public.market_positions for select to authenticated using (user_id = auth.uid());
create policy "own orders" on public.market_orders for select to authenticated using (user_id = auth.uid());
create policy "own ledger" on public.market_ledger for select to authenticated using (user_id = auth.uid());
create policy "own snapshots" on public.market_snapshots for select to authenticated using (user_id = auth.uid());

revoke insert, update, delete on public.market_instruments, public.market_daily, public.market_index_daily, public.market_actions,
  public.market_clock, public.market_day_log, public.market_accounts, public.market_positions, public.market_orders,
  public.market_ledger, public.market_snapshots from authenticated, anon;
revoke all on public.market_instruments, public.market_daily, public.market_index_daily, public.market_actions, public.market_clock,
  public.market_day_log, public.market_accounts, public.market_positions, public.market_orders, public.market_ledger, public.market_snapshots from anon;

-- ---------------------------------------------------------------- settings, channel, storage
insert into public.app_settings (key, value) values
  ('market_rules', '{"starting_cash": 1000000, "loan_limit": 2000000, "loan_rate_pct": 0.5, "mis_leverage": 5}'),
  ('market_charges', '{
    "gst_pct": 18,
    "equity": {"brokerage_pct": 0.1, "brokerage_min": 5, "brokerage_max": 20, "stt_delivery_pct": 0.1, "stt_intraday_sell_pct": 0.025,
               "exchange_pct": 0.00307, "sebi_pct": 0.0001, "stamp_delivery_pct": 0.015, "stamp_intraday_pct": 0.003, "ipft_pct": 0.0001,
               "dp_charge": 20, "square_off_fee": 50},
    "fo": {"brokerage_per_order": 20, "stt_futures_sell_pct": 0.05, "stt_options_sell_pct": 0.15, "exchange_futures_pct": 0.00173,
           "exchange_options_pct": 0.03503, "stamp_futures_pct": 0.002, "stamp_options_pct": 0.003, "ipft_futures_pct": 0.0001, "ipft_options_pct": 0.0005}
  }')
on conflict (key) do nothing;

insert into public.channels (name, kind, position) values ('trades', 'general', 4);

insert into storage.buckets (id, name, public) values ('market', 'market', false) on conflict (id) do nothing;
