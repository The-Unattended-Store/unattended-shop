# Pack and post an order (own stock)

For a shop whose `fulfilment.provider` in `shop.config.json` is `manual`: you hold the stock and post each order yourself. No job does any of this, and no key the harness holds can.

## Where the list is

Every paid order for something physical is noted on its payment in Stripe when the payment completes, or by the hourly sweep if that was missed. The note is three lines of metadata on the payment:

| Name                | Value                                  |
| ------------------- | -------------------------------------- |
| `fulfilment_ref`    | The shop's own reference for the order |
| `fulfilment_status` | `to-pack`                              |
| `fulfilment_items`  | How many items are in it               |

To see what is waiting: in Stripe, search Payments for the metadata `fulfilment_status` with the value `to-pack`. The hourly sweep also reports the count as orders waiting on you.

## Post one

1. Open the payment in Stripe. What was bought is under the checkout's line items; the address is under shipping details.
2. Pack it and post it.
3. On the payment, edit the metadata: change `fulfilment_status` to `posted`. If you have tracking, add `tracking_number`, `carrier` and `tracking_url`.

That is the whole step. Decided by the owner on 20 November 2026: an order is marked posted by hand, in Stripe, where the payment is.

## What does not happen

- **No email is sent to the customer.** The shipped email is sent only for orders a printer posts. Tell the customer yourself, from the shop's mailbox, if you want them told.
- **Nothing is refunded, cancelled or changed by code.** If an order cannot be sent, refund it in Stripe: see `refund.md`.
- **The limits still apply.** More than six items in an order, or more than ten orders in a day, is flagged by the sweep before you pack anything. The settings are `HANDOFF_MAX_ITEMS` and `HANDOFF_MAX_ORDERS_PER_DAY`.
