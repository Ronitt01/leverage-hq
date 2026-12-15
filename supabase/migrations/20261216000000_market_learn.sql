-- Two ways into the market for newcomers:
--   a short profile for every replay stock (what kind of company it is, never which one), and
--   history lessons: famous market moments replayed with real names and real dates, at your own pace.
-- Every table here is read and written by the server with the service role only: RLS on, no policies.

alter table public.market_instruments add column about text;

-- daily bars for each lesson's stocks, in paise; `sym` is the real NSE symbol
create table public.market_history_bars (
  episode text not null,
  sym text not null,
  d date not null,
  o int not null, h int not null, l int not null, c int not null,
  primary key (episode, sym, d)
);

-- one run per member per lesson; trades fill at the close of the day being played
create table public.market_history_runs (
  user_id uuid not null references public.profiles on delete cascade,
  episode text not null,
  step int not null default 0,          -- index of the day being played, from the lesson's first playable day
  cash bigint not null check (cash >= 0),
  holdings jsonb not null default '{}', -- sym -> shares
  trades jsonb not null default '[]',   -- [{ step, sym, side, qty, price }]
  finished boolean not null default false,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, episode)
);

alter table public.market_history_bars enable row level security;
alter table public.market_history_runs enable row level security;
