-- Fun Floor: three daily mini games, the same puzzle for everyone on an IST date.
-- Puzzles hold their answers, so both tables are server-only: RLS on, no policies.

create table public.game_days (
  day date not null,
  game text not null check (game in ('chart', 'hilo', 'maths')),
  puzzle jsonb not null,
  created_at timestamptz not null default now(),
  primary key (day, game)
);

create table public.game_plays (
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  game text not null check (game in ('chart', 'hilo', 'maths')),
  score int not null default 0,
  state jsonb not null default '{}',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (user_id, day, game)
);
create index on public.game_plays (day);

alter table public.game_days enable row level security;
alter table public.game_plays enable row level security;
revoke all on public.game_days, public.game_plays from anon, authenticated;
