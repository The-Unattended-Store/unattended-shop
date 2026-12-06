-- The members' dashboard: daily totals of what happened in the shop, and the
-- list of people who signed up to see them.
--
-- A total is a number for a day: how many pages were opened, how many times a
-- design was looked at or put in a bag, from which country. It never says who
-- and holds no address of any kind. Sales figures are not stored here; they
-- are added up from the orders table when the dashboard is read.
--
-- A member is an email address and the day it joined. Nothing else.
--
-- Safe to run more than once.

create table if not exists public.daily_totals (
  day date not null,
  metric text not null check (metric in ('page', 'view', 'bag', 'check', 'member')),
  -- The design, for a view or a bag. Empty otherwise.
  subject text not null default ''
    check (subject = '' or subject ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  -- Two letters, or empty when the place is not known.
  country text not null default '' check (country = '' or country ~ '^[A-Z]{2}$'),
  n bigint not null default 0 check (n >= 0),
  primary key (day, metric, subject, country)
);

-- How many visitor counts each minute has taken, so a flood stops early.
create table if not exists public.count_guard (
  minute timestamptz primary key,
  n integer not null default 0
);

create table if not exists public.members (
  email text primary key check (length(email) <= 254 and email = lower(email)),
  joined_at timestamptz not null default now(),
  -- True once the address is also on the kit waiting list at the email provider.
  on_kit_list boolean not null default false
);

alter table public.daily_totals enable row level security;
alter table public.count_guard enable row level security;
alter table public.members enable row level security;
revoke all on public.daily_totals, public.count_guard, public.members
  from public, anon, authenticated, email_agent;
grant select, insert, update, delete on public.daily_totals, public.count_guard, public.members
  to service_role;

-- Adds one to a day's total. Answers false when the minute is already full.
-- A design view is also a page opened, so it adds to both.
create or replace function public.count_total(
  p_metric text,
  p_subject text default '',
  p_country text default '',
  p_zone text default 'Pacific/Auckland'
)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_day date := (now() at time zone p_zone)::date;
  v_minute timestamptz := date_trunc('minute', now());
  v_n integer;
begin
  if p_metric in ('page', 'view', 'bag') then
    insert into public.count_guard as g (minute, n) values (v_minute, 1)
    on conflict (minute) do update set n = g.n + 1
    returning g.n into v_n;
    delete from public.count_guard where minute < v_minute - interval '10 minutes';
    if v_n > 600 then
      return false;
    end if;
  end if;

  insert into public.daily_totals as t (day, metric, subject, country, n)
  values (v_day, p_metric, coalesce(p_subject, ''), coalesce(p_country, ''), 1)
  on conflict (day, metric, subject, country) do update set n = t.n + 1;

  if p_metric = 'view' then
    insert into public.daily_totals as t (day, metric, subject, country, n)
    values (v_day, 'page', '', coalesce(p_country, ''), 1)
    on conflict (day, metric, subject, country) do update set n = t.n + 1;
  end if;
  return true;
end;
$$;

-- Adds a member. Answers 'new', 'known' (already a member) or 'busy' (more
-- sign-ups in the last hour than a small shop gets: probably a script).
create or replace function public.join_member(
  p_email text,
  p_zone text default 'Pacific/Auckland'
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  if exists (select 1 from public.members where email = v_email) then
    return 'known';
  end if;
  if (
    select count(*) from public.members where joined_at > now() - interval '1 hour'
  ) >= 200 then
    return 'busy';
  end if;
  insert into public.members (email) values (v_email) on conflict do nothing;
  perform public.count_total('member', '', '', p_zone);
  return 'new';
end;
$$;

-- Everything the dashboard shows, for the last p_days days. Sales are real
-- payments only (livemode), counted gross: what was paid, before anything
-- that happened afterwards.
create or replace function public.dashboard_totals(
  p_days integer default 30,
  p_zone text default 'Pacific/Auckland'
)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with span as (
    select
      (now() at time zone p_zone)::date as today,
      greatest(1, least(coalesce(p_days, 30), 365)) as days
  ),
  days as (
    select generate_series(today - (days - 1), today, interval '1 day')::date as day
    from span
  ),
  counted as (
    select t.day, t.metric, sum(t.n) as n
    from public.daily_totals t, span
    where t.day > span.today - span.days
    group by t.day, t.metric
  ),
  sold as (
    select
      (o.ordered_at at time zone p_zone)::date as day,
      count(*) as orders,
      sum(o.amount_total) as revenue,
      sum((
        select coalesce(sum((item ->> 'quantity')::integer), 0)
        from jsonb_array_elements(o.items) as item
      )) as units
    from public.orders o, span
    where o.livemode
      and (o.ordered_at at time zone p_zone)::date > span.today - span.days
    group by 1
  )
  select jsonb_build_object(
    'days', (
      select jsonb_agg(jsonb_build_object(
        'day', d.day,
        'pages', coalesce((select n from counted c where c.day = d.day and c.metric = 'page'), 0),
        'views', coalesce((select n from counted c where c.day = d.day and c.metric = 'view'), 0),
        'bags', coalesce((select n from counted c where c.day = d.day and c.metric = 'bag'), 0),
        'orders', coalesce((select orders from sold s where s.day = d.day), 0),
        'revenue', coalesce((select revenue from sold s where s.day = d.day), 0)
      ) order by d.day)
      from days d
    ),
    'designs', coalesce((
      select jsonb_agg(row_to_json(x) order by x.views desc, x.bags desc, x.subject)
      from (
        select
          t.subject,
          sum(t.n) filter (where t.metric = 'view') as views,
          coalesce(sum(t.n) filter (where t.metric = 'bag'), 0) as bags
        from public.daily_totals t, span
        where t.day > span.today - span.days
          and t.metric in ('view', 'bag') and t.subject <> ''
        group by t.subject
        order by 2 desc nulls last
        limit 12
      ) x
    ), '[]'::jsonb),
    'countries', coalesce((
      select jsonb_agg(row_to_json(x) order by x.pages desc, x.country)
      from (
        select t.country, sum(t.n) as pages
        from public.daily_totals t, span
        where t.day > span.today - span.days
          and t.metric = 'page' and t.country <> ''
        group by t.country
        order by 2 desc
        limit 8
      ) x
    ), '[]'::jsonb),
    'sales', (
      select jsonb_build_object(
        'orders', coalesce(sum(orders), 0),
        'units', coalesce(sum(units), 0),
        'revenue', coalesce(sum(revenue), 0)
      )
      from sold
    ),
    'currency', coalesce(
      (select min(currency) from public.orders where livemode), 'nzd'
    ),
    'harness', jsonb_build_object(
      'checks', coalesce((select sum(n) from counted where metric = 'check'), 0),
      'printed', (
        select count(*) from public.orders o, span
        where o.livemode and o.status in ('with_printer', 'shipped')
          and (o.ordered_at at time zone p_zone)::date > span.today - span.days
      ),
      'shipped', (
        select count(*) from public.orders o, span
        where o.livemode and o.status = 'shipped'
          and (o.ordered_at at time zone p_zone)::date > span.today - span.days
      )
    ),
    'members', (select count(*) from public.members),
    'since', (select min(day) from public.daily_totals)
  );
$$;

revoke all on function public.count_total(text, text, text, text) from public, anon, authenticated, email_agent;
revoke all on function public.join_member(text, text) from public, anon, authenticated, email_agent;
revoke all on function public.dashboard_totals(integer, text) from public, anon, authenticated, email_agent;
grant execute on function public.count_total(text, text, text, text) to service_role;
grant execute on function public.join_member(text, text) to service_role;
grant execute on function public.dashboard_totals(integer, text) to service_role;
