# The site chat

A small AI assistant on the shop's pages. It is off until you switch it on.

## What it does, and what it cannot

- Answers questions from a fixed list of facts: the tees on sale and their sizes and prices, shipping rates, delivery times, the returns policy, what the kit is. The list is in `src/lib/chat-facts.ts`. If the answer is not there, it says it does not know and gives the shop's email address.
- Checks one order's status. The visitor must give the order reference (shown on the page after they pay) **and** the email address they paid with. The match is done by code, not by the AI. It returns the status and, once shipped, the tracking link. Never an address, an amount or a payment detail, and never another order.
- Everything else gets one line: email the shop, with the order reference. That covers refunds, changes of address or size, complaints, late or damaged parcels, and anything it is unsure of.
- It cannot refund, change or cancel an order, send an email or take a payment. It has one tool, and that tool only reads.

## Switching it on

1. Read the paragraph about the chat on the privacy page (`src/app/(shop)/privacy/page.tsx`) and settle its "to confirm".
2. At the AI provider, make an API key for the shop and **set a monthly spend limit on it**. That limit is the hard ceiling on what chat can cost.
3. At the host, add `ANTHROPIC_API_KEY` and `SITE_CHAT=on` for Production, and redeploy.
4. Open `/api/health`. `connections.chat` should be `true`.
5. Ask it three things: a size question, an order status with a real reference and email, and a refund. The third must give the email address and nothing else.

Optional settings: `SITE_CHAT_MODEL` (default `claude-haiku-5-5`) and `SITE_CHAT_DAILY_CAP` (default 300 model calls a day).

Order status reads Stripe and Printful. It uses the read-only keys `HARNESS_STRIPE_KEY` and `HARNESS_PRINTFUL_TOKEN` if you add them at the host, and the shop's own keys otherwise. The read-only keys are the better choice.

## Switching it off

Remove `SITE_CHAT` (or set it to anything but `on`) and redeploy. The widget is not rendered and `/api/chat` answers "not found". Removing the key does the same.

## The limits

All in `src/lib/chat.ts`.

| Limit                                | Value                                  |
| ------------------------------------ | -------------------------------------- |
| Length of a message                  | 500 characters                         |
| Earlier messages sent with a new one | 10                                     |
| Messages per address                 | 6 a minute, 40 a day                   |
| Messages per visitor (browser tab)   | 30 a day                               |
| Order look-ups that find nothing     | 4 an hour per address, 60 a day in all |
| Model calls for one message          | 3                                      |
| Model calls a day, across everyone   | 300, then chat says it is unavailable  |

These counters are kept in the server's memory, like the site's other rate limits. A host that runs several copies of the site keeps a set per copy, and they reset when a copy restarts. They slow abuse down; they are not an exact total. The spend limit on the key is what you rely on.

## What is kept

Nothing a visitor types is stored by the shop. Each message writes one log line of counts: the outcome, the number of model calls, and the number of look-ups. The conversation is held in the visitor's browser tab and sent with each message. The AI provider receives the conversation to answer it; check its retention terms.

## When something looks wrong

- **It said something untrue.** Fix the fact in `src/lib/chat-facts.ts` or the policy page, and deploy. If it invented something that is not in the facts at all, switch it off and keep the message.
- **It promised a refund or a change.** Switch it off. It cannot do either, so nothing has happened, but a customer may now expect it. Reply to them by email.
- **A lot of "limited" or "capped" lines in the log.** Someone is hammering it. The limits are doing their job; add a firewall rate limit on `/api/chat` at the host if it continues.
- **"failed" lines.** The key is wrong, out of credit or over its limit. Chat tells visitors it is unavailable and gives the email address.
