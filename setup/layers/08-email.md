---
id: email
order: 8
title: Customer email
who: owner
model: small
needs: ["identity"]
open: []
checks:
  - "env:RESEND_API_KEY"
  - "env:EMAIL_FROM"
  - "signoff:mailbox"
---

# Customer email

The emails the shop sends, the sign-up list, and the mailbox customers write to.

**The owner does**

1. Opens a Resend account and verifies the shop's domain there.
2. Types the key: `npm run setup -- key RESEND_API_KEY`. Sets `EMAIL_FROM` to an address on that domain.
3. Sets up the shop's own mailbox for the address in `shop.config.json`, and connects it to their agent runtime **for reading and drafting only**. Use a connection that cannot send.

Every customer email is off until its own switch is set to `true` (`ORDER_EMAIL`, `SHIPPING_EMAIL`, `DIGITAL_DELIVERY_EMAIL`). Those switches are the owner's. An agent never sets them.

**The agent does**

Explains the steps. It does not change the email templates: they are part of the core for now.

**Done when**

The key and the From address are set, and the owner confirms the mailbox is connected for reading and drafting: `npm run setup -- signoff mailbox`.
