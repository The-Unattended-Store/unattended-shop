# The Unattended Kit

**Version 0.9.0. Early access.** The paid kit is not for sale yet: the licence in its `LICENCE.md` is a draft that no lawyer has read. The free core is under the MIT licence. Read "What this is and isn't" before relying on either.

This page describes the paid kit. The free core is the same shop with some parts left out, and its `LICENCE.md` is the MIT licence: "The free core and the paid kit" below says which parts. Where this page names one of them, it comes with the paid kit.

Agent runtimes are the engine. This is the job.

The kit is a small online shop and the set of narrow, scheduled jobs that run it: what each job does, when it runs, what it may touch, and where it must stop and ask a person. It was built from the files that run [unattended.co.nz](https://unattended.co.nz), with that shop's own products, artwork, log and settings replaced by a sample shop.

## What this is and isn't

**What it is.** A working online shop and the jobs that run it, taken from the files behind unattended.co.nz and sold early, while that shop is still being moved onto the kit. Version 1.0.0 is kept for the day unattended.co.nz itself runs on the kit against real Stripe and Printful.

**Bring your own products and supplier.** The shop sells what you put in `src/lib/designs.ts`. A paid order goes one of three ways, set by `fulfilment.provider` in `shop.config.json`: you pack and post your own stock (`manual`, nothing to connect); it is printed to order by Printful (`printful`, the route the original shop uses and the only supplier the kit ships); or it goes to a supplier of your own, which you write from `src/lib/fulfilment/providers/_template.ts` until it passes `tests/fulfilment-contract.test.ts`. A provider you write is yours: the kit does not support it. Printful is here as the worked example, not as a requirement.

**Early access price.** US$39 for the first 50 buyers, US$59 after that. Prices are in US dollars. A purchase includes updates for 12 months.

**What it isn't.** Read this before relying on it.

- **The paid kit is not for sale yet.** The licence in its `LICENCE.md` is a draft that no lawyer has read.
- **Never run against a real service.** Stripe, Printful, Resend and GitLab are exercised only by tests with stand-in replies. The four agent jobs have been exported but never run.
- **Setup is guided, and untried by an outsider.** Open this folder in Claude Code or Codex and say "set up my shop": it follows `setup/START.md`. `npm run setup` shows the fifteen layers (fourteen in the free core) and which are done, and while `npm run dev` is running the same list is at `/setup` on your own machine. It has not yet been run start to finish by someone outside the shop it came from. There is no command that updates a shop to a later version of the kit yet.
- **The print-on-demand pack is a preview.** It is here because the kit is built from the working shop, and that shop prints tees to order through Printful. It has not handled a real order. It creates draft orders only and has no step that confirms or pays for one. Without `PRINTFUL_API_TOKEN` it does nothing. Leave it switched on in `harness/harness.config.json`: two tests and the job list on `/kit` expect its job file to be there.
- **No alerts.** Nothing messages you when a job fails. A failing `health` run exits with an error, so whatever schedules it has to be what tells you.
- **Two agent runtimes, not three.** Adapters ship for Claude Code and Codex. One for Hermes Agent is planned after launch and will come as an update; it is not here.
- **The digital product is called "the kit" in places**: the address `/kit`, a few lines on the thanks and download pages, and the older `KIT_...` names of the `DIGITAL_...` settings. Reword those for what you sell.
- **Sample pictures are drawn placeholders**, labelled "Placeholder image" on the site.

## Ten minutes: the shop in demo mode

You need Node 22.

```sh
npm ci
npm run dev        # http://127.0.0.1:3000
```

Nothing else is needed. With no keys set:

- The shop shows four sample products and a sample download.
- Checkout runs in demo mode: no payment is taken and no order is created.
- To try a digital purchase end to end, start it with `DIGITAL_SALES=open npm run dev`, open `/kit` and press "Run demo purchase". You get a licence link and a placeholder file.

Check your copy:

```sh
npm run typecheck
npm test
npm run build
npm run harness -- validate    # checks the config and every job file
npm run harness -- doctor      # tests each connection, pass or fail, never prints a key
```

## Make it yours

1. **`shop.config.json`**: the shop's name, domain, address and words. The harness reads the same file, so there is nothing to copy across.
2. **`src/lib/designs.ts`**: your products. Pictures go in `public/products/`.
3. **`content/shop-log.json`**: delete the sample lines. This is the only file the daily log job may edit.
4. **The policy pages** in `src/app/(shop)/` (`shipping`, `returns`, `privacy`, `contact`). They are drafts written for a New Zealand shop that prints to order. Rewrite them for your shop and your law, then remove the draft notice in `src/components/Policy.tsx`.
5. **`src/app/page.tsx`** and **`src/app/(shop)/kit/page.tsx`**: the homepage and the page for your digital product.

Read `AGENTS.md` before changing code, or before asking an agent to: this version of Next.js differs from older ones.

## Connect it

[docs/SETUP.md](docs/SETUP.md) lists every connection, in order, and what each one switches on. Type keys into your host's settings or your own `.env.local`. Never paste a key into a chat with an agent.

## The harness

[harness/README.md](harness/README.md) explains the job files, the commands and how to add a job. The rules, in short:

1. Scripts fetch and count. Agents read and write words.
2. Approval means you make the last click. Jobs leave merge requests and drafts.
3. Limits are in the job file, in the runtime's allow list, and in the keys themselves.
4. The job that writes in public never reads what strangers wrote.
5. No job moves money, refunds, sends email, publishes or posts.

| Job               | Kind   | Pack                      |
| ----------------- | ------ | ------------------------- |
| Purchase delivery | Code   | Digital products          |
| Health check      | Script | Core                      |
| Support triage    | Agent  | Core                      |
| Daily shop log    | Agent  | Core                      |
| Weekly numbers    | Agent  | Core                      |
| Proposed changes  | Agent  | Core                      |
| Order hand-off    | Code   | Print-on-demand (preview) |

The job files are runtime-neutral: they name no agent product. Two adapters ship with the kit, for Claude Code and for Codex. Set `runtime` in `harness/harness.config.json` to `claude-code` or `codex`, then `npm run harness -- export`. The two enforce a job's limits differently, and neither enforces everything; `harness/adapters/codex/README.md` and the README each export writes say exactly what is and is not enforced. The kit is not affiliated with any agent runtime.

## The free core and the paid kit

The same files are built into two editions.

- **The free core**: the storefront, the catalogue, Stripe checkout and order emails; packing and posting orders yourself; the setup layers except the harness one; `validate`, `doctor` and the health check job; the sample shop and its tests.
- **The paid kit** adds the four agent jobs (support triage, daily shop log, weekly numbers, proposed changes), the adapters for Claude Code and Codex, the digital products and print-on-demand packs, the operator runbooks, and updates and support.

The free core passes its own checks on its own, and is under the MIT licence: free to use, change and pass on, with no warranty. The paid kit has its own licence, and the upgrade puts that one in place of the MIT one.

To move a shop from the free core to the paid kit, unpack the upgrade zip (`unattended-kit-<version>-upgrade.zip`) over the shop's folder. It holds only the paid kit's own files and the kit's core files that differ. The free core and the upgrade must come from the same build: `npm run setup` says so if they do not. It leaves `shop.config.json`, your products, your pages, `harness/harness.config.json`, `setup/signoff.json` and `setup/answers.md` as they are, and `npm run setup` then lists the harness layer among those still to do. The packs are switched on in `harness/harness.config.json`, and Printful by setting `fulfilment.provider` to `printful` in `shop.config.json`.

## Where things are

| Path                                             | What                                                           |
| ------------------------------------------------ | -------------------------------------------------------------- |
| `shop.config.json`                               | Who the shop is                                                |
| `harness/`                                       | The jobs, the scripts they rely on, the two adapters, runbooks |
| `content/shop-log.json`                          | The public shop log                                            |
| `src/lib/designs.ts`                             | The products, and which are on sale                            |
| `src/lib/catalog.ts`, `commerce.ts`, `stripe.ts` | Prices, bag checks, Stripe-hosted checkout                     |
| `src/lib/licence.ts`, `delivery.ts`              | Licence links and delivery of the digital product              |
| `src/lib/printful.ts`, `handoff.ts`, `sweep.ts`  | Print-on-demand preview                                        |
| `src/app/`                                       | Pages and the server routes                                    |
| `docs/SETUP.md`                                  | What to connect                                                |
| `docs/COMMERCE-CONNECTION.md`                    | Payments: modes, Stripe set-up, going live                     |
| `kit.json`                                       | This kit's version                                             |
