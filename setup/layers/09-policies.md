---
id: policies
order: 9
title: Policies
who: agent
model: standard
needs: ["shipping", "fulfilment"]
open:
  - "src/app/(shop)/shipping"
  - "src/app/(shop)/returns"
  - "src/app/(shop)/privacy"
  - "src/app/(shop)/terms"
  - "src/components/Policy.tsx"
look: ["/shipping", "/returns", "/privacy", "/terms"]
checks:
  - "signoff:policies"
---

# Policies

Shipping, returns, privacy and terms.

The pages in the kit are drafts written for a New Zealand shop that prints to order. They are a starting point, not the buyer's policies.

**Ask the owner**

- Which country's law the shop trades under.
- What they will take back, in how long, and who pays the postage.
- What they do when something arrives wrong or damaged.
- What they keep about customers, and for how long.

**Build**

Rewrite each page for this shop: its country, its supplier, its real delivery times and rates from `shop.config.json`. Mark anything the owner has not decided as "to confirm". Keep the draft notice in `src/components/Policy.tsx` showing.

You are not a lawyer and neither is the kit. Say that to the owner, once, plainly. Suggest they have the pages read by someone who is.

**Done when**

The owner has read all four pages and signed them off: `npm run setup -- signoff policies`. Only then is the draft notice removed.
