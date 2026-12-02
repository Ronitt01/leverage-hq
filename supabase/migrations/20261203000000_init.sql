-- Leverage HQ schema. Every table has RLS. Writes that need validation (scores, orders, tokens,
-- member/role changes, audit, notifications) go through server actions using the service role.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- members
create type public.app_role as enum ('super_admin','admin','group_lead','content_editor','trading_moderator','member');

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.-]{3,32}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  email text,
  bio text not null default '' check (char_length(bio) <= 500),
  role public.app_role not null default 'member',
  status text not null default 'active' check (status in ('active','deactivated')),
  created_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 2 and 40),
  description text not null default '',
  lead_id uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- helpers (security definer so policies can call them without recursion)
create function public.is_active() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'active') $$;
create function public.has_role(roles public.app_role[]) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and status = 'active' and role = any (roles)) $$;
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_role('{super_admin,admin}') $$;
create function public.in_group(g uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid()) $$;

-- ---------------------------------------------------------------- community
create type public.channel_kind as enum ('general','announcements','resources','group');

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind public.channel_kind not null,
  group_id uuid references public.groups on delete set null,
  archived boolean not null default false,
  position int not null default 100,
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles on delete cascade,
  parent_id uuid references public.messages on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  pinned boolean not null default false,
  attachment_path text,
  attachment_name text,
  created_at timestamptz not null default now()
);
create index on public.messages (channel_id, created_at desc);

create table public.reactions (
  message_id uuid not null references public.messages on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  kind text not null check (kind in ('agree','sharp','question')),
  primary key (message_id, user_id, kind)
);

create function public.can_read_channel(c uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.channels ch where ch.id = c and public.is_active() and (
    public.is_admin() or (not ch.archived and (ch.group_id is null or public.in_group(ch.group_id))))) $$;

create function public.can_post_channel(c uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.channels ch where ch.id = c and not ch.archived and public.is_active() and (
    case ch.kind
      when 'general' then true
      when 'announcements' then public.is_admin()
      when 'resources' then public.has_role('{super_admin,admin,content_editor}')
      else public.in_group(ch.group_id) or public.is_admin() end)) $$;

-- a group gets its own channel; deleting a group archives it (FK sets group_id null)
create function public.group_channel() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.channels (name, kind, group_id) values (lower(regexp_replace(new.name, '\s+', '-', 'g')), 'group', new.id);
  elsif tg_op = 'UPDATE' then
    update public.channels set name = lower(regexp_replace(new.name, '\s+', '-', 'g')) where group_id = new.id;
  else
    update public.channels set archived = true where group_id = old.id;
  end if;
  return coalesce(new, old);
end $$;
create trigger groups_channel_ins after insert on public.groups for each row execute function public.group_channel();
create trigger groups_channel_upd after update of name on public.groups for each row execute function public.group_channel();
create trigger groups_channel_del before delete on public.groups for each row execute function public.group_channel();

insert into public.channels (name, kind, position) values
  ('general', 'general', 1), ('announcements', 'announcements', 2), ('learning-resources', 'resources', 3);

-- ---------------------------------------------------------------- knowledge hub
create type public.doc_status as enum ('draft','review','published','archived');

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  summary text not null default '',
  category text not null check (category in ('Equity Research','Financial Modelling','Valuation','Investment Banking',
    'Macroeconomics','Corporate Finance','Derivatives Education','Trading & Risk','Books & Courses','Club Publications')),
  tags text[] not null default '{}',
  owner_id uuid not null default auth.uid() references public.profiles on delete cascade,
  group_id uuid references public.groups on delete cascade, -- null = club-wide
  status public.doc_status not null default 'draft',
  version int not null default 1,
  storage_path text,
  file_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- projects & events
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  purpose text not null default '',
  owner_id uuid not null default auth.uid() references public.profiles on delete cascade,
  group_id uuid references public.groups on delete set null,
  status text not null default 'active' check (status in ('active','on_hold','done')),
  target_date date,
  created_at timestamptz not null default now()
);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects on delete cascade,
  title text not null check (char_length(title) between 2 and 140),
  description text not null default '',
  assignee_id uuid references public.profiles on delete set null,
  creator_id uuid not null default auth.uid() references public.profiles on delete cascade,
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  status text not null default 'todo' check (status in ('backlog','todo','in_progress','review','done')),
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.can_manage_project(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (select 1 from public.projects pr where pr.id = p and (pr.owner_id = auth.uid()
    or (pr.group_id is not null and public.has_role('{group_lead}') and public.in_group(pr.group_id)))) $$;

create table public.events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text not null default '',
  capacity int check (capacity > 0),
  created_by uuid not null default auth.uid() references public.profiles on delete cascade,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create table public.rsvps (
  event_id uuid not null references public.events on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  status text not null check (status in ('going','maybe','not_going')),
  updated_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

-- ---------------------------------------------------------------- skill league
create type public.challenge_type as enum ('market_iq','company_detective','valuation','macro','research_pitch');

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 120),
  type public.challenge_type not null,
  instructions text not null default '',
  rubric text not null default '',
  max_points int not null default 100 check (max_points > 0),
  opens_at timestamptz not null default now(),
  closes_at timestamptz not null,
  max_attempts int not null default 1 check (max_attempts between 1 and 10),
  created_by uuid references public.profiles on delete set null,
  created_at timestamptz not null default now(),
  check (closes_at > opens_at)
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges on delete cascade,
  position int not null default 0,
  prompt text not null,
  kind text not null check (kind in ('single','multi','numeric','text')),
  options text[] not null default '{}',
  correct jsonb, -- hidden from members by column grant
  tolerance numeric not null default 0,
  points int not null default 10
);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  attempt int not null default 1,
  answers jsonb not null default '{}',
  response text not null default '',
  auto_score numeric,
  final_score numeric, -- immutable once set; corrections go to score_adjustments
  feedback text not null default '',
  status text not null default 'submitted' check (status in ('submitted','scored')),
  submitted_at timestamptz not null default now(),
  scored_at timestamptz,
  scored_by uuid references public.profiles on delete set null,
  unique (challenge_id, user_id, attempt)
);

create table public.score_adjustments (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions on delete cascade,
  delta numeric not null,
  reason text not null check (char_length(reason) >= 3),
  actor_id uuid references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

create table public.user_badges (
  user_id uuid not null references public.profiles on delete cascade,
  badge text not null check (badge in ('research_master','valuation_expert','market_analyst','consistency_champion')),
  awarded_by uuid references public.profiles on delete set null,
  awarded_at timestamptz not null default now(),
  primary key (user_id, badge)
);

-- points per member (all time and this week); views run as owner, exposing only names and totals
create view public.member_points as
  with s as (
    select sub.user_id, sub.submitted_at,
      coalesce(sub.final_score, 0) + coalesce((select sum(a.delta) from public.score_adjustments a where a.submission_id = sub.id), 0) as pts
    from public.submissions sub where sub.status = 'scored'
  )
  select p.id as user_id, p.display_name, p.username,
    coalesce(sum(s.pts), 0)::numeric as total_points,
    coalesce(sum(s.pts) filter (where s.submitted_at >= date_trunc('week', now())), 0)::numeric as week_points
  from public.profiles p left join s on s.user_id = p.id
  where p.status = 'active' and public.is_active()
  group by p.id;

-- group score = average points per member, counting every member (size gives no advantage)
create view public.group_points as
  select g.id as group_id, g.name, count(gm.user_id)::int as members,
    round(coalesce(avg(mp.total_points), 0), 1) as avg_points,
    round(coalesce(avg(mp.week_points), 0), 1) as avg_week_points
  from public.groups g
  left join public.group_members gm on gm.group_id = g.id
  left join public.member_points mp on mp.user_id = gm.user_id
  where public.is_active()
  group by g.id;

-- ---------------------------------------------------------------- notifications, news, settings, audit
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  title text not null,
  body text not null default '',
  link text,
  read_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.news_links (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 140),
  url text not null check (url ~ '^https?://'),
  note text not null default '',
  created_by uuid default auth.uid() references public.profiles on delete set null,
  created_at timestamptz not null default now()
);

create table public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.app_settings (key, value) values ('trading_enabled', 'false'), ('stock_blocklist', '[]');

create table public.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles on delete set null,
  action text not null,
  target_type text,
  target_id text,
  reason text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- trading lab
create table public.alpaca_connections (
  user_id uuid primary key references public.profiles on delete cascade,
  mode text not null check (mode in ('oauth','demo')),
  token_enc text, -- AES-GCM ciphertext, hidden by column grant
  status text not null default 'connected' check (status in ('connected','reconnect_required','disconnected')),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.trade_theses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  symbol text not null,
  thesis text not null check (char_length(thesis) >= 40),
  catalyst text not null,
  horizon text not null,
  risk text not null,
  invalidation text not null,
  created_at timestamptz not null default now(),
  locked_at timestamptz
);

create table public.club_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  thesis_id uuid references public.trade_theses on delete set null,
  idempotency_key text not null unique,
  alpaca_order_id text unique,
  symbol text not null,
  side text not null check (side in ('buy','sell')),
  type text not null check (type in ('market','limit')),
  qty int not null check (qty > 0),
  limit_price numeric,
  status text not null default 'pending',
  filled_qty numeric not null default 0,
  filled_avg_price numeric,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reflections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  thesis_id uuid references public.trade_theses on delete set null,
  symbol text not null,
  outcome text not null,
  thesis_accuracy text not null check (thesis_accuracy in ('right','partly','wrong')),
  lesson text not null,
  followed_plan boolean not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.channels enable row level security;
alter table public.messages enable row level security;
alter table public.reactions enable row level security;
alter table public.documents enable row level security;
alter table public.projects enable row level security;
alter table public.tasks enable row level security;
alter table public.events enable row level security;
alter table public.rsvps enable row level security;
alter table public.challenges enable row level security;
alter table public.questions enable row level security;
alter table public.submissions enable row level security;
alter table public.score_adjustments enable row level security;
alter table public.user_badges enable row level security;
alter table public.notifications enable row level security;
alter table public.news_links enable row level security;
alter table public.app_settings enable row level security;
alter table public.audit_logs enable row level security;
alter table public.alpaca_connections enable row level security;
alter table public.trade_theses enable row level security;
alter table public.club_orders enable row level security;
alter table public.reflections enable row level security;

create policy "members read profiles" on public.profiles for select to authenticated using (public.is_active());
create policy "update own profile" on public.profiles for update to authenticated using (id = auth.uid() and public.is_active());

create policy "members read groups" on public.groups for select to authenticated using (public.is_active());
create policy "members read memberships" on public.group_members for select to authenticated using (public.is_active());

create policy "read channels" on public.channels for select to authenticated using (public.can_read_channel(id));

create policy "read messages" on public.messages for select to authenticated using (public.can_read_channel(channel_id));
create policy "post messages" on public.messages for insert to authenticated with check (
  author_id = auth.uid() and (public.can_post_channel(channel_id)
    or (parent_id is not null and public.can_read_channel(channel_id))));
create policy "delete own or admin" on public.messages for delete to authenticated using (author_id = auth.uid() or public.is_admin());
create policy "admin pins" on public.messages for update to authenticated using (public.is_admin());

create policy "read reactions" on public.reactions for select to authenticated using (
  exists (select 1 from public.messages m where m.id = message_id and public.can_read_channel(m.channel_id)));
create policy "react" on public.reactions for insert to authenticated with check (
  user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.can_read_channel(m.channel_id)));
create policy "unreact" on public.reactions for delete to authenticated using (user_id = auth.uid());

create policy "read documents" on public.documents for select to authenticated using (public.is_active() and (
  public.has_role('{super_admin,admin,content_editor}') or owner_id = auth.uid()
  or (status = 'published' and (group_id is null or public.in_group(group_id)))));
create policy "create documents" on public.documents for insert to authenticated with check (
  owner_id = auth.uid() and (public.is_admin() or (public.has_role('{content_editor}') and status in ('draft','review'))));
create policy "edit documents" on public.documents for update to authenticated
  using (public.is_admin() or (owner_id = auth.uid() and public.has_role('{content_editor}') and status in ('draft','review')))
  with check (public.is_admin() or status in ('draft','review'));
create policy "delete documents" on public.documents for delete to authenticated using (public.is_admin());

create policy "read projects" on public.projects for select to authenticated using (public.is_active());
create policy "create projects" on public.projects for insert to authenticated with check (
  owner_id = auth.uid() and (public.is_admin() or (public.has_role('{group_lead}') and group_id is not null and public.in_group(group_id))));
create policy "edit projects" on public.projects for update to authenticated using (public.can_manage_project(id));
create policy "delete projects" on public.projects for delete to authenticated using (public.can_manage_project(id));

create policy "read tasks" on public.tasks for select to authenticated using (public.is_active());
create policy "create tasks" on public.tasks for insert to authenticated with check (creator_id = auth.uid() and public.can_manage_project(project_id));
-- shortcut: assignees may update the whole task row (UI only offers status); tighten with a column grant if abused
create policy "edit tasks" on public.tasks for update to authenticated using (public.can_manage_project(project_id) or assignee_id = auth.uid());
create policy "delete tasks" on public.tasks for delete to authenticated using (public.can_manage_project(project_id));

create policy "read events" on public.events for select to authenticated using (public.is_active());
create policy "admin events" on public.events for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "read rsvps" on public.rsvps for select to authenticated using (public.is_active());
create policy "own rsvp" on public.rsvps for all to authenticated using (user_id = auth.uid() and public.is_active()) with check (user_id = auth.uid() and public.is_active());

create policy "read open challenges" on public.challenges for select to authenticated using (public.is_admin() or (public.is_active() and opens_at <= now()));
create policy "read questions" on public.questions for select to authenticated using (
  exists (select 1 from public.challenges c where c.id = challenge_id and (public.is_admin() or (public.is_active() and c.opens_at <= now()))));
create policy "read own submissions" on public.submissions for select to authenticated using (user_id = auth.uid() or public.is_admin());
create policy "read own adjustments" on public.score_adjustments for select to authenticated using (public.is_admin()
  or exists (select 1 from public.submissions s where s.id = submission_id and s.user_id = auth.uid()));
create policy "read badges" on public.user_badges for select to authenticated using (public.is_active());

create policy "own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "mark read" on public.notifications for update to authenticated using (user_id = auth.uid());

create policy "read links" on public.news_links for select to authenticated using (public.is_active());
create policy "admin links" on public.news_links for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "read settings" on public.app_settings for select to authenticated using (public.is_active());
create policy "read audit" on public.audit_logs for select to authenticated using (public.is_admin());

create policy "own connection" on public.alpaca_connections for select to authenticated using (user_id = auth.uid());
create policy "own theses" on public.trade_theses for select to authenticated using (user_id = auth.uid());
create policy "own or moderated orders" on public.club_orders for select to authenticated using (
  user_id = auth.uid() or public.has_role('{super_admin,admin,trading_moderator}'));
create policy "own reflections" on public.reflections for select to authenticated using (user_id = auth.uid());

-- column-level hiding
revoke select, update on public.profiles from authenticated, anon;
grant select (id, username, display_name, bio, role, status, created_at) on public.profiles to authenticated;
grant update (display_name, bio) on public.profiles to authenticated;
revoke select on public.questions from authenticated, anon;
grant select (id, challenge_id, position, prompt, kind, options, tolerance, points) on public.questions to authenticated;
revoke select on public.alpaca_connections from authenticated, anon;
grant select (user_id, mode, status, connected_at, updated_at) on public.alpaca_connections to authenticated;
revoke update on public.messages from authenticated;
grant update (pinned) on public.messages to authenticated;

revoke all on public.member_points, public.group_points from anon;
grant select on public.member_points, public.group_points to authenticated;

-- realtime
alter publication supabase_realtime add table public.messages, public.reactions, public.notifications;
