-- Insider tips: posted by admins and trading moderators when they choose, stamped right or wrong once they play out.
-- `mode` records whether the tip was made true or fake from the replay's future, so it never leaves the server:
-- RLS is on with no policies, and the app reads this table with the service role only.
create table public.market_tips (
  id bigint generated always as identity primary key,
  tipster text not null check (tipster in ('rakesh', 'bunty', 'vip')),
  instrument_id integer not null references public.market_instruments (id),
  up boolean not null,
  mode text not null check (mode in ('true', 'fake', 'manual')),
  body text not null check (char_length(body) between 1 and 280),
  day integer not null,          -- replay day it was posted on
  minute numeric not null,       -- replay minute it was posted at (375 = after the close)
  base_price bigint not null,    -- paise: the price when it was posted
  resolves integer not null,     -- stamped once this day's close is in
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index market_tips_day on public.market_tips (day desc);
alter table public.market_tips enable row level security;
