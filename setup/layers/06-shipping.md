---
id: shipping
order: 6
title: Shipping and tax
who: agent
model: small
needs: ["identity"]
open:
  - "shop.config.json"
  - "src/app/(shop)/shipping"
look: ["/shipping"]
checks:
  - "config.shipping"
  - "signoff:shipping-rates"
---

# Shipping and tax

Where the shop ships, what it costs and how long it takes.

**Ask the owner**

- Which countries. Each one is a two-letter code with a label.
- For each: the charge for the first item, for each extra item, and the order value at which shipping is free.
- How long from payment to delivery: the making or packing, then the post.
- Whether their prices include tax, and what the shop must say about it. You are not a tax adviser: write what they tell you, and say so if they are unsure.

**Build**

`shipping` and `deliveryDays` in `shop.config.json`. Amounts are whole cents. The first country listed is the one the bag starts on. A shop that sells only a download has no shipping: say so and stop.

Rates must cover what the supplier charges with tax included. If the supplier's charge is not known yet, mark the rates provisional on the shipping page and come back after the fulfilment layer.

**Done when**

At least one country is set with sensible numbers and the owner has confirmed the rates: `npm run setup -- signoff shipping-rates`.
