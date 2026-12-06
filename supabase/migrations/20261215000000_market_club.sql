-- The club side of the market: crowd positioning and a daily floor report, trade theses scored by the replay,
-- licensed fund managers running funds members can invest in, and a league of rule-based bots.
-- Every table here is read and written by the server with the service role only: RLS on, no policies.

-- the floor report is posted by the market itself, so a message can have no author
alter table public.messages alter column author_id drop not null;

-- special access on top of a member's role
create table public.market_licences (
  user_id uuid not null references public.profiles on delete cascade,
  kind text not null check (kind in ('bot_builder', 'fund_manager')),
  granted_by uuid references public.profiles on delete set null,
  granted_at timestamptz not null default now(),
  primary key (user_id, kind)
);

-- #1 on the weekly board, recorded once the week (IST, Monday start) is over
create table public.market_week_winners (
  week_start date primary key,
  user_id uuid references public.profiles on delete set null,
  gain bigint not null
);

-- one report per finished replay day; `data` holds the figures, the message is its post in the community
create table public.market_floor_reports (
  day int primary key,
  data jsonb not null,
  message_id uuid references public.messages on delete set null,
  created_at timestamptz not null default now()
);

-- a thesis can only be posted on a live position; entry is that position's average price
create table public.market_theses (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles on delete cascade,
  instrument_id smallint not null references public.market_instruments,
  side text not null check (side in ('long', 'short')),
  entry int not null check (entry > 0),
  stop int not null check (stop > 0),
  target int not null check (target > 0),
  reason text not null check (char_length(reason) between 10 and 600),
  day int not null,
  minute numeric(7, 3) not null,
  ends int not null,              -- last replay day it plays out over
  status text not null default 'open' check (status in ('open', 'target', 'stop', 'expired')), -- saved once settled
  r real,                         -- result in units of risk, once settled
  last int,                       -- the price it settled at
  created_at timestamptz not null default now(),
  check ((side = 'long' and stop < entry and entry < target) or (side = 'short' and target < entry and entry < stop))
);
create index on public.market_theses (instrument_id, id desc);
create index on public.market_theses (user_id, id desc);

create table public.market_thesis_cosigns (
  thesis_id bigint not null references public.market_theses on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (thesis_id, user_id)
);

-- managers: apply after two weekly wins in a row, approved by an admin or trading moderator
create table public.market_fund_applications (
  user_id uuid primary key references public.profiles on delete cascade,
  pitch text not null check (char_length(pitch) between 20 and 600),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references public.profiles on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

-- a fund follows its manager's own portfolio: NAV is 100 at launch and moves with the manager's net worth
-- (fees paid to them taken out), struck at every close
create table public.market_funds (
  id bigint generated always as identity primary key,
  manager_id uuid not null unique references public.market_accounts on delete cascade,
  name text not null unique check (char_length(name) between 3 and 40),
  fee_pct int not null default 20 check (fee_pct between 0 and 30),
  base_day int not null,
  base_worth bigint not null check (base_worth > 0),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

create table public.market_fund_stakes (
  fund_id bigint not null references public.market_funds on delete cascade,
  user_id uuid not null references public.market_accounts on delete cascade,
  units numeric(20, 6) not null check (units > 0),
  cost bigint not null,           -- paise put in
  in_week date not null,          -- IST week of the latest top-up; money comes out from the next week on
  primary key (fund_id, user_id)
);
create index on public.market_fund_stakes (user_id);

create table public.market_fund_flows (
  id bigint generated always as identity primary key,
  fund_id bigint not null references public.market_funds on delete cascade,
  user_id uuid not null references public.market_accounts on delete cascade,
  day int not null,
  kind text not null check (kind in ('in', 'out', 'fee')),
  units numeric(20, 6) not null default 0,
  amount bigint not null,         -- paise: in and out from the investor's side, fee to the manager
  created_at timestamptz not null default now()
);
create index on public.market_fund_flows (fund_id, day);

-- investing and withdrawing move cash and units together; the investor's version guards against a commit in between,
-- and a fee bumps the manager's version so their own commit in flight retries on top of it
create function public.market_fund_move(p_user uuid, p_version integer, p_fund bigint, p_day integer, p_kind text,
  p_cash bigint, p_units numeric, p_cost bigint, p_week date, p_fee bigint, p_note text)
 returns boolean language plpgsql security definer set search_path to '' as $$
declare
  v_manager uuid;
begin
  update public.market_accounts set cash = cash + p_cash, version = version + 1 where user_id = p_user and version = p_version;
  if not found then return false; end if;
  select manager_id into v_manager from public.market_funds where id = p_fund and status = 'open';
  if v_manager is null then raise exception 'That fund is closed.'; end if;

  if p_kind = 'in' then
    insert into public.market_fund_stakes (fund_id, user_id, units, cost, in_week) values (p_fund, p_user, p_units, p_cost, p_week)
    on conflict (fund_id, user_id) do update set units = public.market_fund_stakes.units + excluded.units,
      cost = public.market_fund_stakes.cost + excluded.cost, in_week = excluded.in_week;
  else
    delete from public.market_fund_stakes where fund_id = p_fund and user_id = p_user;
    if not found then raise exception 'You have nothing in that fund.'; end if;
  end if;
  insert into public.market_fund_flows (fund_id, user_id, day, kind, units, amount) values (p_fund, p_user, p_day, p_kind, p_units, -p_cash);
  insert into public.market_ledger (user_id, day, kind, amount, note) values (p_user, p_day, 'fund', p_cash, p_note);

  if p_fee > 0 then
    update public.market_accounts set cash = cash + p_fee, version = version + 1 where user_id = v_manager;
    insert into public.market_fund_flows (fund_id, user_id, day, kind, amount) values (p_fund, v_manager, p_day, 'fee', p_fee);
    insert into public.market_ledger (user_id, day, kind, amount, note) values (v_manager, p_day, 'fund', p_fee, 'Performance fee from your fund');
  end if;
  return true;
end $$;
revoke all on function public.market_fund_move from public, anon, authenticated;

-- bots: rules only, never code; they trade a paper book on daily prices from the day they go live
create table public.market_bots (
  id bigint generated always as identity primary key,
  owner_id uuid not null references public.profiles on delete cascade,
  name text not null unique check (char_length(name) between 3 and 30),
  rules jsonb not null,
  start_day int not null,
  retired_day int,
  created_at timestamptz not null default now()
);

alter table public.market_licences enable row level security;
alter table public.market_week_winners enable row level security;
alter table public.market_floor_reports enable row level security;
alter table public.market_theses enable row level security;
alter table public.market_thesis_cosigns enable row level security;
alter table public.market_fund_applications enable row level security;
alter table public.market_funds enable row level security;
alter table public.market_fund_stakes enable row level security;
alter table public.market_fund_flows enable row level security;
alter table public.market_bots enable row level security;
