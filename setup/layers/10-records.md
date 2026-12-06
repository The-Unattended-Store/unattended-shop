---
id: records
order: 10
title: Records
who: owner
model: small
optional: true
needs: ["checkout"]
open: []
checks:
  - "env:SUPABASE_URL"
  - "env:SUPABASE_SECRET_KEY"
---

# Records

A copy of customers and orders in the shop's own database. Optional. Without it everything still works: Stripe stays the record.

It is needed for the live window, the members' dashboard and the site chat's order look-up.

**The owner does**

Creates a Supabase project in their own account, in a region near their customers, and types `npm run setup -- key SUPABASE_SECRET_KEY`. Sets `SUPABASE_URL`.

**The agent does**

With the owner's go-ahead, creates the tables from `supabase/migrations/` as `supabase/README.md` describes. It reads no customer rows.

**Done when**

Both settings are in place and `npm run harness -- doctor` passes the database row.
