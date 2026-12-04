-- When a member first opened the in-app Member guide. Null = never, so the Dashboard sends them there once.
-- Members may read it on their own row; only the server sets it.
alter table public.profiles add column guide_seen_at timestamptz;
grant select (guide_seen_at) on public.profiles to authenticated;
