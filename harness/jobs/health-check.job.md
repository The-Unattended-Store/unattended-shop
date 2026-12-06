---
id: health-check
name: Health check
version: 1
kind: script
trigger:
  schedule: "5 * * * *"
  timezone: shop
  manual: true
reads: [site, payments]
may:
  - site.fetch
  - payments.read
  - journal.append
approval:
  alone: [run the checks, record a change of state in the journal]
  owner: [any fix]
  never:
    [change the site, create a payment, fake an order, retry until it passes]
on_failure: stop-and-report
entry: harness health --journal
---

Notices within the hour if the shop, checkout, payment webhook or download is broken. A plain script with no agent, so it costs nothing to run and cannot be talked into anything.

It checks that:

- the health report answers and the shop is in the mode it should be;
- the home page, kit page, log and shop load;
- checkout refuses a bad bag, and in demo mode accepts a good one (it never creates a payment);
- the payment webhook refuses an unsigned call, which proves it is configured without faking an order;
- the download refuses a bad link;
- Stripe has no undelivered webhooks in the last day (when the harness holds a read-only Stripe key);
- every paid tee order has reached the printer (when the print-on-demand pack is on).

A failing check exits with an error, and whatever schedules the job tells the owner. A check that cannot run counts as a failure. It records a journal line only when the result changes, so the journal shows when something broke and when it recovered. It never fixes anything.
