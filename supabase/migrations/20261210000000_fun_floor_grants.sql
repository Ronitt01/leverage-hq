-- Fun Floor tables are read and written only by the server (service role). Grant it explicitly rather than
-- relying on default privileges, which depend on the role the migration ran as.
grant select, insert, update, delete on public.game_days, public.game_plays to service_role;
