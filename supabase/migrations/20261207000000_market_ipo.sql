-- Market replay stage 2: IPO board, applications, random-draw allotment and GMP.

-- One row per IPO. Server-only: the GMP series and subscription are derived from the listing price,
-- so members never read this table directly; the server sends only what is public on the current day.
create table public.market_ipos (
  instrument_id smallint primary key references public.market_instruments(id) on delete cascade,
  announce_day int not null,
  open_day int not null,
  close_day int not null,
  listing_day int not null,
  issue_price int not null,          -- paise
  lot int not null check (lot > 0),
  max_lots int not null check (max_lots > 0),
  retail_sub numeric not null,       -- final retail subscription (x times); above 1 means a random draw
  gmp int[] not null,                -- computed GMP in paise, one per day from announce_day
  gmp_override int,                  -- set by an admin; shown instead of the computed GMP while not null
  gmp_override_at timestamptz,
  allotted boolean not null default false,
  check (announce_day <= open_day and open_day <= close_day and close_day < listing_day)
);

-- A member's application. Money moves through market_commit with the rest of the account.
create table public.market_ipo_applications (
  user_id uuid not null references public.profiles(id) on delete cascade,
  instrument_id smallint not null references public.market_ipos(instrument_id) on delete cascade,
  lots int not null check (lots > 0),
  amount bigint not null,            -- paise blocked when applying
  applied_day int not null,
  status text not null check (status in ('applied', 'allotted', 'not_allotted', 'listed', 'cancelled')),
  allotted_lots int,                 -- written only by market_ipo_allot
  primary key (user_id, instrument_id)
);

alter table public.market_ipos enable row level security;
alter table public.market_ipo_applications enable row level security;
create policy "own applications" on public.market_ipo_applications for select to authenticated using (user_id = auth.uid());
revoke all on public.market_ipos from authenticated, anon;
revoke insert, update, delete on public.market_ipo_applications from authenticated, anon;
revoke all on public.market_ipo_applications from anon;

-- The draw, once per IPO, after subscription closes. Like retail allotment: if the retail portion is
-- oversubscribed, each applicant wins one lot with probability 1/subscription; otherwise everyone gets what they asked for.
create function public.market_ipo_allot(p_instrument smallint) returns void language plpgsql security definer set search_path = '' as $$
declare v_sub numeric;
begin
  update public.market_ipos set allotted = true where instrument_id = p_instrument and not allotted returning retail_sub into v_sub;
  if not found then return; end if;
  update public.market_ipo_applications
    set allotted_lots = case when v_sub <= 1 then lots when random() < 1 / v_sub then 1 else 0 end
    where instrument_id = p_instrument and status = 'applied';
end $$;
revoke all on function public.market_ipo_allot from public, anon, authenticated;
grant execute on function public.market_ipo_allot to service_role;

-- market_commit gains the account's IPO application changes, saved in the same transaction.
drop function public.market_commit(uuid, int, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb);
create function public.market_commit(
  p_user uuid, p_version int, p_account jsonb, p_positions jsonb, p_order_updates jsonb, p_new_orders jsonb, p_ledger jsonb, p_snapshots jsonb,
  p_ipo jsonb default '[]'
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

  -- a new or changed application can't land after the draw has run
  if exists (select 1 from jsonb_to_recordset(p_ipo) as x(instrument_id smallint, status text)
             join public.market_ipos i using (instrument_id) where x.status = 'applied' and i.allotted) then
    raise exception 'Applications for this IPO have closed.';
  end if;
  insert into public.market_ipo_applications (user_id, instrument_id, lots, amount, applied_day, status)
    select p_user, x.instrument_id, x.lots, x.amount, x.applied_day, x.status
    from jsonb_to_recordset(p_ipo) as x(instrument_id smallint, lots int, amount bigint, applied_day int, status text)
  on conflict (user_id, instrument_id) do update   -- allotted_lots is the draw's, never the account's
    set lots = excluded.lots, amount = excluded.amount, applied_day = excluded.applied_day, status = excluded.status,
        allotted_lots = case when excluded.status = 'applied' then null else public.market_ipo_applications.allotted_lots end;

  return v_ids;
end $$;
revoke all on function public.market_commit from public, anon, authenticated;
grant execute on function public.market_commit to service_role;
