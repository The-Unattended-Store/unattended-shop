---
id: checkout
order: 5
title: Checkout and payments
who: owner
model: none
needs: ["catalogue"]
open: []
checks:
  - "core.intact"
  - "env:STRIPE_SECRET_KEY"
  - "env:STRIPE_WEBHOOK_SECRET"
---

# Checkout and payments

Taking money. The code ships working and is not changed during setup.

With no key the shop runs a demo checkout: no payment is taken and nothing is created. That is the right state until this layer.

**The owner does**

1. Opens a Stripe account, or signs in to theirs.
2. Types a **test** key: `npm run setup -- key STRIPE_SECRET_KEY`. The typing is hidden, and a live key is refused here.
3. Registers the webhook for `/api/stripe/webhook` as `docs/COMMERCE-CONNECTION.md` describes, and types its secret: `npm run setup -- key STRIPE_WEBHOOK_SECRET`.
4. Places a test-mode order with one of Stripe's test cards.

**The agent does**

Explains each step and runs `npm run harness -- doctor` after it. It never sees, asks for or repeats a key.

**Done when**

Both settings are in place and no core file has changed. Live payments are the last layer, not this one.
