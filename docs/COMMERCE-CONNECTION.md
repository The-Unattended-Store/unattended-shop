# Checkout and payments

See also [HARNESS-STATUS.md](HARNESS-STATUS.md) for everything else that has to be connected.

Status: Stripe-hosted Checkout is implemented and covered by tests with a mocked Stripe. It has **not** been run against a real Stripe account, in test or live mode. No Stripe account is connected and no payment has been taken.

## How it works

1. The bag lives in the customer's browser. At checkout the browser posts only product ids, sizes, quantities and the delivery country to `POST /api/checkout`.
2. The server validates that against the catalogue (`src/lib/commerce.ts`) and works out every price and the shipping charge itself. Prices sent by a browser are ignored.
3. In Stripe mode the server creates a Checkout Session (`src/lib/stripe.ts`) and the customer is sent to Stripe's own payment page. Stripe collects the card, the delivery address (limited to the chosen country) and a phone number. Card details never touch this site.
4. Before redirecting, the server checks that Stripe's total equals its own and that the address is on `checkout.stripe.com`.
5. After payment Stripe calls `POST /api/stripe/webhook`. The signature is verified before the body is parsed. A `checkout.session.completed` event is written to the server log as an `[order]` line (session id, amount, country, pack list; no customer details).
6. Then plain code, with no agent, handles the order. A tee order is created at the printer as a draft (`src/lib/handoff.ts`); a person confirms it there. A kit purchase is delivered as a licence link (`src/lib/delivery.ts`).

The kit is bought on its own from `/kit`, not through the bag: one item, no shipping, no delivery address. It can be bought only when `DIGITAL_SALES=open`.

## Modes

| Environment                                  | What checkout does                                          |
| -------------------------------------------- | ----------------------------------------------------------- |
| No `STRIPE_SECRET_KEY` (default)             | Demo. Shows a `DEMO-` receipt. No payment, no order.        |
| `STRIPE_SECRET_KEY=sk_test_…`                | Real Stripe Checkout in test mode. Test cards only.         |
| `STRIPE_SECRET_KEY=sk_live_…` alone          | Refused with a 503. Never falls back to a demo "success".   |
| `sk_live_…` **and** `STRIPE_ALLOW_LIVE=true` | Live payments.                                              |
| `COMMERCE_MODE=demo`                         | Forces demo whatever keys are set.                          |
| `HOLDING_PAGE=true`                          | Checkout is closed (503) and the shop pages are not served. |

## Setting up Stripe test mode

Do this in the Stripe and Vercel dashboards. Do not paste keys into chat, code or commits.

1. In Stripe (test mode), copy the **Secret key** (`sk_test_…`) from Developers > API keys.
2. In Vercel: Project > Settings > Environment Variables, add `STRIPE_SECRET_KEY` with that value for Preview (and Production if the production site should run test mode before launch).
3. In Stripe: Developers > Webhooks > Add endpoint. URL `https://<deployed-domain>/api/stripe/webhook`, event `checkout.session.completed`. Copy the endpoint's **Signing secret** (`whsec_…`).
4. In Vercel, add `STRIPE_WEBHOOK_SECRET` with that value. Redeploy.
5. Place a test order with card `4242 4242 4242 4242`, any future expiry, any CVC. Check: the Stripe page shows the right items, NZD totals and shipping; you land on `/checkout/success`; the payment appears in Stripe; the webhook delivery shows 200; an `[order]` line appears in the Vercel logs.

## Going live (needs the owner's explicit approval)

Replace both values with the live key and the live endpoint's signing secret, add `STRIPE_ALLOW_LIVE=true`, redeploy, and place one real low-value order end to end. Before that: confirm shipping rates, GST treatment, the policy pages, and that Stripe is set to email receipts.

## Known limits

- **No order store.** Stripe holds each order, address and receipt, and the printer holds the production record. Each can be found from the other. The shop needs no database; the optional copy of customers and orders is described in `supabase/README.md`.
- **Customer emails are built and switched off.** The kit's licence link and "your order has shipped" are fixed templates, sent only when `DIGITAL_DELIVERY_EMAIL` or `SHIPPING_EMAIL` is `true`.
- **No stock control.** Nothing stops an out-of-stock size being sold.
- **Shipping is a flat rate** (`SHIPPING` in `src/lib/catalog.ts`): NZ $14 and AU $18 for the first item, plus $2.50 for each extra item, free over $150 / $220. Checked against the printer on 18 November 2026.
- **GST is not calculated.** Prices are charged as shown. Decide with an accountant whether they include GST and whether Stripe Tax is needed.
- **Rate limiting is basic** (`src/lib/ratelimit.ts`): 10 checkout attempts a minute per address, counted per server instance. Add Vercel firewall rules for a hard limit.
- **The sign-up route only saves addresses when Resend is connected** (`RESEND_API_KEY` and `RESEND_SEGMENT_ID`). Otherwise it logs the address and says so. No confirmation email is sent either way.
- Abandoned checkouts leave unpaid sessions in Stripe, which expire on their own.
