# Changelog

The kit has one version number. Each job file also has its own `version`.

## 0.9.0 (2026-12-06)

Early access. The first packaged version. 1.0.0 is kept for when unattended.co.nz itself runs on the kit against real Stripe and Printful.

- The store: Stripe-hosted checkout with server-side prices, demo mode by default, a live-payments switch, a holding page, a public shop log.
- Core jobs: health check, support triage, daily shop log, weekly numbers, proposed changes.
- Digital products pack: purchase delivery with licence links and a download page.
- Print-on-demand pack, as a preview: paid orders handed to Printful as drafts.
- Adapters for two agent runtimes, Claude Code and Codex, from the same job files. The scripts the jobs rely on, and the runbooks.
- A site chat, switched off by default: answers from the shop's own facts and checks one order's status when the reference and checkout email match. See `harness/runbooks/site-chat.md`.
- An optional database copy of customers and orders (Supabase), with a table for support cases. See `supabase/README.md`.
- Emails to customers in the shop's own look, each behind its own switch: order confirmation, shipped with tracking, and the kit's licence link.
- Shipping charged as a first-item rate plus an amount for each extra item.
- A terms of sale page beside shipping, returns, privacy and contact.
- Cookie-free page counts (Vercel Web Analytics) with a one-time notice and a way out.
- A live window, switched off by default: recent real activity in the shop (a design opened, a design put in a bag, an order, the hourly check), by town or country and never by person. See `supabase/README.md`.
- A members' dashboard at `/dashboard`, on with the live window: daily totals of visits, design views, bag adds, orders and gross revenue, drawn in dots, for anyone who signs up with an email. See `supabase/README.md`.
- Search engines and AI assistants: robots rules, a sitemap, `/llms.txt` and structured data, all behind `ALLOW_INDEXING`.
- A sample shop in place of the original: sample products, placeholder pictures, sample log lines.
- Guided setup in fifteen layers: `npm run setup`, `setup/START.md` and the `/setup` page.

- Two editions from one commit: `npm run kit:build` writes the free core and the paid kit, each with a checksum, and fails if a paid file is in the free one. Each edition passes its own checks.
- The free core is under the MIT licence. The paid kit's licence is still a draft, so the paid kit is not for sale yet.
- An upgrade zip for a free shop whose owner buys the paid kit: it adds the paid files and leaves the owner's own files as they are. `npm run setup` says so when the upgrade and the free core are not from the same build.

Not yet included: an upgrade command, alerts when a job fails.

Planned after launch, and included in updates: a third adapter, for Hermes Agent.
