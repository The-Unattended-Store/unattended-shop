-- The live window: what has just happened in the shop, for anyone to see.
--
-- One short row per event, and nothing in a row says who. There is no
-- internet address, no browser detail, no email and no order reference. A
-- visitor's place is the town and country the host worked out, or less.
-- Rows are deleted after 14 days.
--
-- This table stands apart from customers, orders and support_cases: nothing
-- here points at them, and the functions below never read them.
--
-- Access: the shop server only (the project's secret key), through the two
-- functions at the end. The public keys and the email agent get nothing.
--
-- Safe to run more than once.

create table if not exists public.site_activity (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  -- view: a design's page was opened. bag: a design went into a bag.
  -- order: a real (not test) payment came in. check: the hourly check ran.
  kind text not null check (kind in ('view', 'bag', 'order', 'check')),
  -- A design's address on the site (its slug), or 'kit'. Never free text.
  subject text check (subject is null or subject ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  -- How many items an order held.
  quantity integer check (quantity is null or quantity between 1 and 999),
  city text check (city is null or length(city) between 1 and 60),
  country text check (country is null or country ~ '^[A-Z]{2}$')
);

create index if not exists site_activity_at_idx on public.site_activity (at desc);

alter table public.site_activity enable row level security;
revoke all on public.site_activity from public, anon, authenticated, email_agent;
grant select, insert, delete on public.site_activity to service_role;

-- Adds one event. Answers false when it was left out: a repeat, or more than
-- the window takes in a minute.
create or replace function public.add_activity(
  p_kind text,
  p_subject text default null,
  p_quantity integer default null,
  p_city text default null,
  p_country text default null
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  delete from public.site_activity where at < now() - interval '14 days';

  if p_kind = 'check' then
    -- Only the latest check is kept, so the window is never a wall of them.
    delete from public.site_activity where kind = 'check';
  elsif p_kind in ('view', 'bag') then
    -- A ceiling on what visitors can add, however many pages are opened.
    if (
      select count(*) from public.site_activity
      where kind in ('view', 'bag') and at > now() - interval '1 minute'
    ) >= 30 then
      return false;
    end if;
    -- The same thing from the same place twice in two minutes is one event:
    -- a page reloaded, not a second visitor.
    if exists (
      select 1 from public.site_activity
      where kind = p_kind
        and subject is not distinct from p_subject
        and city is not distinct from p_city
        and country is not distinct from p_country
        and at > now() - interval '2 minutes'
    ) then
      return false;
    end if;
  elsif p_kind = 'order' then
    -- A payment notice that arrives twice is still one order.
    if exists (
      select 1 from public.site_activity
      where kind = 'order'
        and subject is not distinct from p_subject
        and quantity is not distinct from p_quantity
        and at > now() - interval '10 minutes'
    ) then
      return false;
    end if;
  end if;

  insert into public.site_activity (kind, subject, quantity, city, country)
  values (p_kind, p_subject, p_quantity, p_city, p_country);
  return true;
end;
$$;

-- The newest events, and how many design pages were opened in the last hour.
create or replace function public.recent_activity(p_limit integer default 30)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'events', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'at', e.at,
          'kind', e.kind,
          'subject', e.subject,
          'quantity', e.quantity,
          'city', e.city,
          'country', e.country
        )
        order by e.at desc, e.id desc
      )
      from (
        select * from public.site_activity
        order by at desc, id desc
        limit least(greatest(coalesce(p_limit, 30), 1), 50)
      ) e
    ), '[]'::jsonb),
    'views_last_hour', (
      select count(*) from public.site_activity
      where kind = 'view' and at > now() - interval '1 hour'
    )
  );
$$;

-- Only the shop server may call these.
revoke all on function
  public.add_activity(text, text, integer, text, text),
  public.recent_activity(integer)
from public, anon, authenticated, email_agent;
grant execute on function
  public.add_activity(text, text, integer, text, text),
  public.recent_activity(integer)
to service_role;
