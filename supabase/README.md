# The shop's database

Three tables in a Supabase project: `customers`, `orders` and `support_cases`. They tie a support email to the order it is about.

**This is a copy, not the record.** Stripe holds the payments and Printful holds the printer's orders. The shop's server refreshes `customers` and `orders` from them with plain code, and the whole copy can be rebuilt at any time. If the database is down or not set up, the shop takes payments and hands orders to the printer exactly as it does without one: the copy is written last, and a failed write is logged and left.

Nothing here holds a postal address, a phone number, a card detail or the text of an email.

## The tables

| Table           | One row per        | Written by      | Holds                                                                                                                                |
| --------------- | ------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `customers`     | email address      | The shop server | Email, name, date of first order, number of orders                                                                                   |
| `orders`        | paid order         | The shop server | Order reference, customer email, items (design, size, quantity), amount and currency, status, Stripe and Printful ids, tracking link |
| `support_cases` | email conversation | The email agent | Date, customer email, link to the Gmail thread, order reference if there is one, category, a short summary, what was replied, status |

Order status is one of `paid`, `with_printer`, `shipped`, `held` (a person needs to look) and `refunded`. A support case is `open`, `waiting_on_customer`, `waiting_on_owner` or `closed`. A case's summary is capped at 1,000 characters and its reply at 2,000, so an email cannot be pasted in.

The order reference is the last eight characters of the Stripe checkout session id. It is what the customer sees on the page after paying.

## Who can do what

Row level security is on for all three tables. The public keys (`anon`, `authenticated`) have no access at all: no grants and no policy.

| Who             | How it connects                                          | Can                                                                 | Cannot                                                                    |
| --------------- | -------------------------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| The shop server | The project's **secret key** (service role), at the host | Write `customers` and `orders`, through three database functions    | Nothing in code reads these tables or touches the cases                   |
| The email agent | Its own database login, `email_agent`                    | Read `customers` and `orders`. Read, add and update `support_cases` | Change a customer or an order. Delete anything. Call the shop's functions |

No other agent job has any access. The public shop log and the weekly numbers never read these tables, and the site chat reads Stripe and Printful directly. A test fails if that changes. The live window (below) has a table of its own and reads only that.

## Setting it up

### 1. Run the migration

In the Supabase dashboard for the shop's own project: **SQL Editor**, new query, paste the whole of `supabase/migrations/20261118090000_customers_orders_support_cases.sql`, and run it. It is safe to run twice.

The editor warns that the query "includes destructive operations". That is the migration clearing its own triggers and access rules before setting them again, and taking access away from the public keys; it drops no table and no data.

The shop server writes through the project's Data API, so that must be on: **Integrations**, **Data API**, "Enable Data API". It is on by default in a new project.

Check it worked. This should list three tables, each with `true`:

```sql
select relname, relrowsecurity
from pg_class
where relname in ('customers', 'orders', 'support_cases');
```

### 2. Connect the shop server

At the host, for Production, then redeploy:

| Variable              | Value                                                                                        |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`        | The project URL: `https://<project-ref>.supabase.co`                                         |
| `SUPABASE_SECRET_KEY` | The project's secret key (Settings, API keys). Older projects call it the `service_role` key |

Never the publishable or `anon` key, and never with a `NEXT_PUBLIC_` name. `/api/health` then reports `supabase: true`.

### 3. Fill the tables

Where the harness keys are (`HARNESS_STRIPE_KEY`, `HARNESS_PRINTFUL_TOKEN`), with `SUPABASE_URL` and `SUPABASE_SECRET_KEY` also set:

```sh
npm run harness -- sync-orders --dry-run   # counts only, writes nothing
npm run harness -- sync-orders
```

It prints counts and nothing else. Run it again whenever the copy is in doubt.

### 4. Give the email agent its login

The migration creates the role `email_agent` with no password, so it cannot log in yet. Give it one yourself, in the SQL Editor. Use a long random password from your password manager and do not save the query:

```sql
alter role email_agent with login password 'PASTE-A-LONG-RANDOM-PASSWORD';
```

The email agent then connects to the database as that user, with the connection details under **Connect** in the dashboard (the session pooler; the user name there takes the form `email_agent.<project-ref>`). Put that connection string where the email agent keeps its secrets, and nowhere else.

To take its access away: `alter role email_agent with nologin;`

Not checked here: this login has not been tried against a live project, and an agent that can only speak to Supabase's web API (not to Postgres directly) would instead need a signed token that names the `email_agent` role. Ask before going that way; the tables and policies do not change.

**Do not give the email agent the secret key.** That key can do anything.

### 5. Stripe

For a refund to show up here by itself, add the event `charge.refunded` to the shop's webhook endpoint in Stripe. Without it, a refund appears the next time `sync-orders` runs.

## The live window

A fourth table, `site_activity`, feeds the live window on the home page and on `/log`. It is separate from the three above: nothing in it points at a customer or an order, and the code that reads it never reads them.

| Kind    | Written when                                 | Holds                                     |
| ------- | -------------------------------------------- | ----------------------------------------- |
| `view`  | A visitor opens a design's page              | The design, and the town and/or country   |
| `bag`   | A visitor puts a design in their bag         | The design, and the town and/or country   |
| `order` | A real payment comes in (never a test one)   | The design if there was one, and how many |
| `check` | The hourly check runs (only the latest kept) | Nothing else                              |

A row has no internet address, no browser details, no email and no order reference. The town and country come from the host (Vercel works them out from the visitor's address and passes only the answer on); off Vercel no place is recorded. Rows are deleted after 14 days. The same view from the same place within two minutes is one row, and visitors together can add at most 30 rows a minute.

To switch it on:

1. Run `supabase/migrations/20261118150000_site_activity.sql` in the SQL Editor, the same way as the first migration.
2. At the host, set `LIVE_ACTIVITY` to `city` ("Someone in Auckland, NZ is looking at ...") or `country` ("Someone in New Zealand ..."), then redeploy. `/api/health` then reports `liveWindow: true`.
3. Read the privacy page and the first-visit notice on the redeployed site. Both now describe the window. A visitor who chooses "Don't count me" is left out of it.

Only real events are shown. A quiet shop shows a quiet window, and falls back to the shop log on the home page when there is nothing to show at all. Whether showing a town is acceptable depends on where your visitors are: `country` is the cautious choice, and the right one if you sell to people in the EU or UK without taking advice first.

## The members' dashboard

`/dashboard` shows daily totals to anyone who signs up with an email address.
It is on whenever the live window is on; `MEMBER_DASHBOARD=off` hides it. Run
`migrations/20261119100000_dashboard.sql` first.

- `daily_totals` holds a number for a day: pages opened, design views, bag
  adds, hourly checks, new members, by country. No address, no browser, no
  person. A visitor who chose "Don't count me" is never in it.
- Sales are not stored there. They are added up from `orders` when the page is
  read: real payments only (`livemode`), gross, with no margin and no refunds.
- `members` holds an email address and the date it joined. A new member is
  also put on the kit waiting list when `RESEND_DIGITAL_SEGMENT_ID` is set.
- Signing up sets one cookie, `member`, which says only that this browser is a
  member. It is signed with `MEMBER_SECRET`, or with a key worked out from the
  database key when that is empty.
- When the shop can send email (`RESEND_API_KEY` and `EMAIL_FROM`), a visitor
  is emailed a 6-digit code and a link, both good for 30 minutes, and becomes a
  member only by typing the code into the sign-up page or opening the link.
  The code opens the dashboard where the email was entered; the link opens it
  on the browser it is opened in. Guesses at a code are limited to five per
  address in half an hour. `MEMBER_CONFIRM=off`, or no email set-up, opens the
  dashboard as soon as an address is entered.
- Against scripts: a hidden field, a limit per address, a check that the
  email's domain takes mail, and a ceiling of 200 new members an hour.

Only the shop server can read or write these tables.

## What the email agent should know

- Look a customer up by their lower-cased email address in `customers` and `orders`.
- One row in `support_cases` per Gmail thread. `gmail_thread_url` is unique, so use it to find the row to update.
- Write a summary in your own words. Never paste the email, an address or a phone number.
- `category` is one of: `order-status`, `delivery`, `fault`, `return`, `sizing`, `kit`, `pre-sale`, `other`.
- An order's status here can be minutes behind. For anything that matters, the owner checks Stripe and Printful.

## How the copy is kept

| When                              | What is written                                                     |
| --------------------------------- | ------------------------------------------------------------------- |
| Stripe says a checkout was paid   | The customer and the order. Status `with_printer`, `held` or `paid` |
| Printful says an order changed    | The order's status and tracking link                                |
| Stripe says a charge was refunded | The order's status                                                  |
| `sync-orders`                     | Everything, re-read from Stripe and Printful                        |

Every write is keyed on the order reference and can be repeated. A later stage is never replaced by an earlier one (a late "paid" does not undo "shipped"), except by `sync-orders`, which has just re-read both services. Log lines say `written` or `failed` and nothing about the customer.
