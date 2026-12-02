-- Skill League fixes:
-- 1. Points count only the best scored attempt per challenge (previously every attempt was summed).
-- 2. A finalised score cannot be changed; corrections go through score_adjustments.

create or replace view public.member_points as
  with s as (
    select sub.user_id, sub.challenge_id, sub.submitted_at,
      coalesce(sub.final_score, 0) + coalesce((select sum(a.delta) from public.score_adjustments a where a.submission_id = sub.id), 0) as pts
    from public.submissions sub where sub.status = 'scored'
  ), best as (
    select distinct on (user_id, challenge_id) user_id, submitted_at, pts
    from s order by user_id, challenge_id, pts desc, submitted_at
  )
  select p.id as user_id, p.display_name, p.username,
    coalesce(sum(b.pts), 0)::numeric as total_points,
    coalesce(sum(b.pts) filter (where b.submitted_at >= date_trunc('week', now())), 0)::numeric as week_points
  from public.profiles p left join best b on b.user_id = p.id
  where p.status = 'active' and public.is_active()
  group by p.id;

create function public.lock_final_score() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.final_score is not null and new.final_score is distinct from old.final_score then
    raise exception 'Final scores are locked; add a score adjustment with a reason instead.';
  end if;
  return new;
end $$;
create trigger submissions_lock_final_score before update on public.submissions
  for each row execute function public.lock_final_score();
