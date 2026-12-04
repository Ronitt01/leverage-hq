-- Active time per member per UTC day, for Admin → Usage. Only admins can read it; members can
-- only add to their own row, through track_activity().
create table public.member_activity (
  user_id uuid not null references public.profiles on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  seconds integer not null default 0 check (seconds between 0 and 86400),
  last_seen timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.member_activity enable row level security;
create policy "admins read activity" on public.member_activity for select to authenticated using (public.is_admin());

-- Adds the caller's active seconds. A call can never add more than the wall-clock time since the
-- last one, so a second tab or a tampered client can't inflate the total.
create function public.track_activity(p_seconds integer) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then return; end if;
  insert into public.member_activity as a (user_id, seconds)
  values (auth.uid(), least(greatest(p_seconds, 0), 90))
  on conflict (user_id, day) do update
    set seconds = least(a.seconds + least(excluded.seconds, greatest(extract(epoch from now() - a.last_seen)::integer, 0)), 86400),
        last_seen = now();
end $$;
revoke execute on function public.track_activity(integer) from public, anon;
grant execute on function public.track_activity(integer) to authenticated;

-- Per-member totals; security_invoker keeps the admins-only policy in force.
create view public.member_activity_summary with (security_invoker = true) as
select user_id,
  coalesce(sum(seconds) filter (where day = (now() at time zone 'utc')::date), 0)::integer as today,
  coalesce(sum(seconds) filter (where day > (now() at time zone 'utc')::date - 7), 0)::integer as week,
  coalesce(sum(seconds) filter (where day > (now() at time zone 'utc')::date - 30), 0)::integer as month,
  sum(seconds)::integer as total,
  max(last_seen) as last_seen
from public.member_activity
group by user_id;
grant select on public.member_activity_summary to authenticated;
