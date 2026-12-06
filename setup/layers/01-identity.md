---
id: identity
order: 1
title: Identity
who: agent
model: small
needs: []
open:
  - "shop.config.json"
checks:
  - "config.not-sample"
  - "config.valid"
---

# Identity

Who the shop is. Everything else reads from this.

**Ask the owner**

- The shop's name, and the address it will live at. If they have not bought the domain, say so plainly and carry on: you cannot check that a name or a domain is free, and you must not say that it is.
- The address customers write to.
- Where the shop is based, and its timezone.
- The currency it sells in and how its customers write dates and money (`currency`, `locale`).
- One sentence on what it sells, and one on who for.

**Build**

Fill in `shop.config.json`: `name`, `wordmark`, `sign`, `domain`, `host`, `email`, `location`, `timezone`, `currency`, `locale`, `sells`, and the short lines of copy (`story`, `promise`, `description`, `title`, `tagline`, `holding`, `shopIntro`, `audience`). Leave `shipping`, `fulfilment`, `theme`, `nav` and `heroActions` for their own layers.

**Done when**

No sample value is left in those fields, and the currency, locale and timezone are real ones.
