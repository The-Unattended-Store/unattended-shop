---
id: fulfilment
order: 7
title: Fulfilment
who: owner
model: standard
needs: ["catalogue", "shipping"]
open:
  - "src/lib/fulfilment/registry.ts"
  - "shop.config.json"
  - "harness/packs/print-on-demand/printful-map.json?"
checks:
  - "config.provider"
  - { check: "env:PRINTFUL_API_TOKEN", when: "provider:printful" }
  - { check: "env:PRINTFUL_WEBHOOK_TOKEN", when: "provider:printful" }
  - { check: "env:HARNESS_CRON_SECRET", when: "provider:printful" }
  - "signoff:fulfilment"
---

# Fulfilment

How a paid order becomes a parcel.

**Ask the owner** which of these the shop is:

- **Printed to order by Printful.** `fulfilment.provider` is `printful`. Printful comes with the paid kit: if `src/lib/fulfilment/providers/printful.ts` is not in this copy, this is the free core, and the choice is one of the next two.
- **Their own stock, packed and posted by them.** `fulfilment.provider` is `manual`. Nothing to connect.
- **Another supplier.** A provider has to be written against `src/lib/fulfilment/types.ts`, starting from `providers/_template.ts`, and it must pass `tests/fulfilment-contract.test.ts`. Tell the owner plainly that the kit does not support the result. That work is its own task, not part of this layer.
- **Downloads only.** No supplier. Leave the provider as it is.

**Printful** (paid kit)

The owner sets up each product in their Printful store under the product's own name, then types the keys: `npm run setup -- key PRINTFUL_API_TOKEN`, `PRINTFUL_WEBHOOK_TOKEN` and `HARNESS_CRON_SECRET`. Then `npm run harness -- printful-map` matches the shop's products to the store, and the owner registers the webhook. Orders arrive at Printful as drafts. The owner confirms each one there, which is the moment money is spent. Nothing in the kit confirms an order.

**Own stock**

Read `harness/runbooks/pack-and-post.md` with the owner. Orders are marked posted by hand, in Stripe.

**Done when**

The provider is set, its keys are in place, and the owner has read how an order reaches them: `npm run setup -- signoff fulfilment`. For printed goods, a real sample ordered and approved is part of going live.
