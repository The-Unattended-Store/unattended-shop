-- Customers, orders and support cases.
--
-- A COPY, not the record. Stripe holds the payments and Printful holds the
-- printer's orders; these tables are refreshed from them by plain code and can
-- be rebuilt at any time with `npm run harness -- sync-orders`. Nothing here
-- holds a postal address, a phone number, a card detail or an email body.
--
-- Two kinds of access, and no other:
--   the shop server   the project's secret (service role) key. Writes customers
--                     and orders through the functions at the end of this file.
--   the email agent   the role `email_agent`. Reads customers and orders; reads
--                     and writes support_cases only.
-- The public keys (anon, authenticated) can see and do nothing.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.customers (
  email text primary key
    check (email = lower(email) and email ~ '^[^[:space:]@]+@[^[:space:]@]+$' and length(email) <= 254),
  name text check (name is null or length(name) <= 200),
  first_order_at timestamptz,
  order_count integer not null default 0 check (order_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  -- The reference the customer is shown and quotes: the last eight characters
  -- of the Stripe checkout session id.
  reference text primary key check (reference ~ '^[A-Za-z0-9]{8}$'),
  customer_email text not null references public.customers (email) on update cascade,
  kind text not null check (kind in ('tees', 'kit')),
  -- [{"design": "...", "size": "M", "quantity": 1}]
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  -- In the smallest unit of `currency` (cents).
  amount_total integer not null check (amount_total >= 0),
  currency text not null check (currency ~ '^[a-z]{3}$'),
  status text not null
    check (status in ('paid', 'with_printer', 'shipped', 'held', 'refunded')),
  stripe_session_id text not null unique,
  stripe_payment_intent text,
  -- False for a Stripe test-mode order.
  livemode boolean not null default false,
  -- Our reference on the Printful order, worked out from the session id.
  printful_external_id text unique,
  printful_order_id bigint,
  tracking_url text check (tracking_url is null or tracking_url ~ '^https://'),
  ordered_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists orders_customer_email_idx on public.orders (customer_email);
create index if not exists orders_payment_intent_idx on public.orders (stripe_payment_intent);

-- One row per email conversation, written by the email agent. A summary of
-- what was asked and what was said, never the email itself.
create table if not exists public.support_cases (
  id uuid primary key default gen_random_uuid(),
  case_date date not null default current_date,
  -- Not a foreign key: people write in who have never ordered.
  customer_email text not null
    check (customer_email = lower(customer_email) and length(customer_email) <= 254),
  gmail_thread_url text
    check (gmail_thread_url is null or gmail_thread_url ~ '^https://mail\.google\.com/'),
  order_reference text references public.orders (reference) on update cascade on delete set null,
  category text not null
    check (category in ('order-status', 'delivery', 'fault', 'return', 'sizing', 'kit', 'pre-sale', 'other')),
  summary text not null check (length(summary) between 1 and 1000),
  reply_or_recommendation text check (reply_or_recommendation is null or length(reply_or_recommendation) <= 2000),
  status text not null default 'open'
    check (status in ('open', 'waiting_on_customer', 'waiting_on_owner', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists support_cases_customer_email_idx on public.support_cases (customer_email);
create index if not exists support_cases_status_idx on public.support_cases (status);
create unique index if not exists support_cases_thread_idx
  on public.support_cases (gmail_thread_url) where gmail_thread_url is not null;

-- ---------------------------------------------------------------------------
-- updated_at
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists customers_touch on public.customers;
create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();
drop trigger if exists support_cases_touch on public.support_cases;
create trigger support_cases_touch before update on public.support_cases
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.support_cases enable row level security;

-- Nothing for the public keys: no grants, and no policy that names them.
revoke all on public.customers, public.orders, public.support_cases from public, anon, authenticated;

-- The email agent. Created without a password: see docs/SUPABASE.md for how
-- the owner gives it one. It cannot log in until then.
do $$
begin
  if not exists (select from pg_roles where rolname = 'email_agent') then
    create role email_agent nologin noinherit;
  end if;
end
$$;

grant usage on schema public to email_agent;
revoke all on public.customers, public.orders, public.support_cases from email_agent;
grant select on public.customers, public.orders to email_agent;
grant select, insert, update on public.support_cases to email_agent;

drop policy if exists email_agent_reads_customers on public.customers;
create policy email_agent_reads_customers on public.customers
  for select to email_agent using (true);

drop policy if exists email_agent_reads_orders on public.orders;
create policy email_agent_reads_orders on public.orders
  for select to email_agent using (true);

drop policy if exists email_agent_reads_cases on public.support_cases;
create policy email_agent_reads_cases on public.support_cases
  for select to email_agent using (true);
drop policy if exists email_agent_adds_cases on public.support_cases;
create policy email_agent_adds_cases on public.support_cases
  for insert to email_agent with check (true);
drop policy if exists email_agent_updates_cases on public.support_cases;
create policy email_agent_updates_cases on public.support_cases
  for update to email_agent using (true) with check (true);
-- No delete policy: a case is closed, not removed.

-- ---------------------------------------------------------------------------
-- What the shop server calls. Each is safe to call again with the same values.
-- ---------------------------------------------------------------------------

-- How far along an order is. A later stage is never replaced by an earlier
-- one unless the caller says to (the backfill, which has just re-read both
-- Stripe and Printful).
create or replace function public.order_status_rank(p_status text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case p_status
    when 'paid' then 1
    when 'held' then 1
    when 'with_printer' then 2
    when 'shipped' then 3
    when 'refunded' then 4
    else 0
  end;
$$;

create or replace function public.refresh_customer(p_email text)
returns void
language sql
set search_path = ''
as $$
  update public.customers c
  set order_count = s.order_count,
      first_order_at = s.first_order_at
  from (
    select count(*)::integer as order_count, min(ordered_at) as first_order_at
    from public.orders
    where customer_email = p_email
  ) s
  where c.email = p_email
    and (c.order_count, c.first_order_at) is distinct from (s.order_count, s.first_order_at);
$$;

-- Adds or refreshes one order and its customer.
create or replace function public.record_order(p_order jsonb, p_force boolean default false)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_order ->> 'customer_email'));
  v_name text := nullif(trim(p_order ->> 'customer_name'), '');
  v_status text := p_order ->> 'status';
  v_previous text;
begin
  insert into public.customers (email, name)
  values (v_email, v_name)
  on conflict (email) do update
    set name = coalesce(excluded.name, public.customers.name)
    where public.customers.name is distinct from coalesce(excluded.name, public.customers.name);

  select customer_email into v_previous
  from public.orders where reference = p_order ->> 'reference';

  insert into public.orders as o (
    reference, customer_email, kind, items, amount_total, currency, status,
    stripe_session_id, stripe_payment_intent, livemode,
    printful_external_id, printful_order_id, tracking_url, ordered_at
  )
  values (
    p_order ->> 'reference',
    v_email,
    p_order ->> 'kind',
    coalesce(p_order -> 'items', '[]'::jsonb),
    (p_order ->> 'amount_total')::integer,
    lower(p_order ->> 'currency'),
    v_status,
    p_order ->> 'stripe_session_id',
    p_order ->> 'stripe_payment_intent',
    coalesce((p_order ->> 'livemode')::boolean, false),
    p_order ->> 'printful_external_id',
    (p_order ->> 'printful_order_id')::bigint,
    p_order ->> 'tracking_url',
    (p_order ->> 'ordered_at')::timestamptz
  )
  on conflict (reference) do update
    set customer_email = excluded.customer_email,
        kind = excluded.kind,
        items = excluded.items,
        amount_total = excluded.amount_total,
        currency = excluded.currency,
        stripe_payment_intent = coalesce(excluded.stripe_payment_intent, o.stripe_payment_intent),
        livemode = excluded.livemode,
        printful_external_id = coalesce(excluded.printful_external_id, o.printful_external_id),
        printful_order_id = coalesce(excluded.printful_order_id, o.printful_order_id),
        tracking_url = coalesce(excluded.tracking_url, o.tracking_url),
        ordered_at = excluded.ordered_at,
        status = case
          when p_force
            or public.order_status_rank(excluded.status) >= public.order_status_rank(o.status)
          then excluded.status
          else o.status
        end
    -- The same payment, never a different one that happens to share a reference.
    where o.stripe_session_id = excluded.stripe_session_id;

  perform public.refresh_customer(v_email);
  if v_previous is not null and v_previous <> v_email then
    perform public.refresh_customer(v_previous);
  end if;
  return p_order ->> 'reference';
end;
$$;

-- What the printer says about an order: where it is, and the tracking link.
create or replace function public.set_order_progress(
  p_printful_external_id text,
  p_printful_order_id bigint,
  p_status text,
  p_tracking_url text default null
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_rows integer;
begin
  update public.orders o
  set printful_order_id = coalesce(p_printful_order_id, o.printful_order_id),
      tracking_url = coalesce(p_tracking_url, o.tracking_url),
      status = case
        when public.order_status_rank(p_status) >= public.order_status_rank(o.status)
        then p_status
        else o.status
      end
  where o.printful_external_id = p_printful_external_id;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

create or replace function public.set_order_refunded(p_stripe_payment_intent text)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_rows integer;
begin
  update public.orders
  set status = 'refunded'
  where stripe_payment_intent = p_stripe_payment_intent and status <> 'refunded';
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;

-- Only the shop server may call these.
revoke all on function
  public.record_order(jsonb, boolean),
  public.set_order_progress(text, bigint, text, text),
  public.set_order_refunded(text),
  public.refresh_customer(text),
  public.order_status_rank(text),
  public.touch_updated_at()
from public, anon, authenticated, email_agent;
grant execute on function
  public.record_order(jsonb, boolean),
  public.set_order_progress(text, bigint, text, text),
  public.set_order_refunded(text),
  public.refresh_customer(text),
  public.order_status_rank(text)
to service_role;
