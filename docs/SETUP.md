# Setup: what to connect

This page covers the free core and the paid kit. A step marked **paid kit** is for the parts only the paid kit holds: the agent jobs, the adapters, the packs and the operator runbooks. In the free core, skip those steps.

Nothing here is needed to run the shop in demo mode. Connect things in this order, and only the ones you need.

Keys go into your host's environment settings (for example Vercel: Project > Settings > Environment Variables) or your own `.env.local`. Never paste a key into a chat with an agent, and never commit one. `.env.example` describes every setting.

After each step, run:

```sh
npm run harness -- doctor
```

It tests each connection and prints pass or fail. It never prints a key.

## 1. Make the shop yours

`shop.config.json`, `src/lib/designs.ts`, the policy pages. See the README.

## 2. A code host

Put the project in your own private repository. GitLab or GitHub: set `repository.host` in `harness/harness.config.json` to `gitlab` or `github`. On GitHub no scheduler file is written yet; schedule each job's `run.sh` yourself. Protect the main branch so that nothing but you can merge to it. Every change a job proposes arrives as a merge request.

## 3. Payments, in test mode first

| Setting                 | What                                                             |
| ----------------------- | ---------------------------------------------------------------- |
| `STRIPE_SECRET_KEY`     | A Stripe **test** key. Absent: demo checkout.                    |
| `STRIPE_WEBHOOK_SECRET` | From the webhook you register for `/api/stripe/webhook`.         |
| `STRIPE_ALLOW_LIVE`     | Leave unset. A live key is refused until this is exactly `true`. |

Follow `docs/COMMERCE-CONNECTION.md` when you are ready for real money. The paid kit also has a runbook for that day, `harness/runbooks/going-live.md`; the free core does not hold it, and there the going-live section of `docs/COMMERCE-CONNECTION.md` and the last setup layer are the steps.

## 4. The digital product

| Setting                  | What                                                                                                  |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| `DIGITAL_LICENCE_SECRET` | Any random text, 32 characters or more. Signs licence links. Changing it breaks links already issued. |
| `DIGITAL_FILE_URL`       | An https address of your real file, kept somewhere private. `DIGITAL_FILE_TOKEN` if it needs one.     |
| `DIGITAL_SALES`          | `open` puts it on sale. Anything else shows the waitlist.                                             |

## 5. Email lists and customer emails (Resend)

| Setting                                                                 | What                                                            |
| ----------------------------------------------------------------------- | --------------------------------------------------------------- |
| `RESEND_API_KEY`, `RESEND_SEGMENT_ID`                                   | Saves shop sign-ups. Missing: the address is only logged.       |
| `RESEND_DIGITAL_SEGMENT_ID`                                             | A separate list for the digital product's waitlist.             |
| `EMAIL_FROM`, `DIGITAL_DELIVERY_EMAIL`, `ORDER_EMAIL`, `SHIPPING_EMAIL` | The three customer emails. Each is **off** until set to `true`. |

## 6. Read-only keys for the harness

The health check uses the Stripe key. The repository token is for the agent jobs (**paid kit**).

These are set where the jobs run, not at the host. They are separate keys so the harness cannot do what the shop's own keys can.

| Setting                                          | What                                                                                             |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `HARNESS_STRIPE_KEY`                             | A Stripe restricted key with read access only.                                                   |
| `HARNESS_GITLAB_TOKEN`, `HARNESS_GITLAB_PROJECT` | On GitLab: a token that cannot push to the main branch.                                          |
| `HARNESS_GITHUB_TOKEN`, `HARNESS_GITHUB_REPO`    | On GitHub: a fine-grained token that can read pull requests on this repository and nothing else. |

## 7. The shop's mailbox (paid kit)

Support triage needs the shop's own mailbox connected to your agent runtime for reading and drafting only, never sending. Name the connector in your runtime's adapter file: `harness/adapters/claude-code/adapter.yaml`, or `harness/adapters/codex/adapter.yaml` (which also needs the connector's address). Until you do, support triage is not exported. Use a connector that cannot send.

## 8. The journal

In the free core the only job that writes to it is the health check.

Each job run leaves one line of counts and references in a private `ops` branch. See `harness/runbooks/journal.md`.

## 9. Schedule the jobs

In the free core the one job is the health check, which uses no agent: schedule `npm run harness -- health --journal` hourly with whatever runs scheduled commands for you, and have a failure reach you. The rest of this step is **paid kit**.

Choose the agent runtime that will run the jobs and set `runtime` in `harness/harness.config.json` to `claude-code` or `codex`. The job files are the same for both.

```sh
npm run harness -- export
```

Then follow the README it writes into `.harness/export/<runtime>/`. Run each job by hand and read what it did before you schedule it.

**On Codex**, each agent job runs in a sandbox with no network and can write only the files its job file names. It cannot commit or push: when it finishes, the runner checks which files changed and opens the merge request itself. You need the `codex` command line, `CODEX_API_KEY` where the jobs run, and the harness's own keys in `.env.local` (in a pipeline, a File-type variable named `HARNESS_ENV_FILE`). Read `harness/adapters/codex/README.md` first: it lists what Codex cannot enforce, which includes a limit on turns.

**On Claude Code**, each agent job is given a list of the only tools and commands it may use. The export's README covers headless runs and desktop scheduled tasks.

You can keep both exports and move between runtimes at any time: `npm run harness -- export claude-code` and `npm run harness -- export codex` each write their own folder.

## Print-on-demand (preview, paid kit)

Only if you print to order through Printful, and only after reading the note in the README. It needs `PRINTFUL_API_TOKEN`, `PRINTFUL_WEBHOOK_TOKEN`, `HARNESS_CRON_SECRET`, a read-only `HARNESS_PRINTFUL_TOKEN`, your products set up in your Printful store, and `npm run harness -- printful-map` run to match them. Orders are created as drafts. You confirm each one in Printful, which is the moment money is spent.

## Questions

Write to hello@unattended.co.nz. The kit comes from unattended.co.nz.
