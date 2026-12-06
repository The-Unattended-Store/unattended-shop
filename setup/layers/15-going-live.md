---
id: going-live
order: 15
title: Going live
who: owner
model: none
needs: ["checkout", "policies", "hosting", "harness?"]
open: []
checks:
  - "signoff:test-order"
  - "signoff:live"
---

# Going live

Real money and real customers. Every step here is the owner's. An agent shows this page and the checks, and changes nothing.

**Before**

- A test-mode order of each kind the shop sells, start to finish: `npm run setup -- signoff test-order`.
- For printed goods, a real sample has arrived and is right.
- The policy pages are signed off and the draft notice is gone.
- `npm run harness -- doctor` and `npm run harness -- health` pass.

**The owner does**, following `harness/runbooks/going-live.md` where this copy of the kit has it (the paid kit does; in the free core, these four steps and `docs/COMMERCE-CONNECTION.md` are the guide):

1. Enters the live Stripe key and its webhook secret at the host, and sets `STRIPE_ALLOW_LIVE=true`.
2. Places one real order and refunds it.
3. Switches on the customer emails they want.
4. Sets `ALLOW_INDEXING=true`.

**Done when**

The owner says so: `npm run setup -- signoff live`.
