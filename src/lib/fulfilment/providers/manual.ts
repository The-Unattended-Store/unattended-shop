/**
 * Own stock: the owner packs and posts each order. No supplier account.
 *
 * The pack-and-post list is kept as a note on the payment itself, the way a
 * printer's order id is, so it needs no database:
 *
 *   fulfilment_ref     our reference for the order
 *   fulfilment_status  "to-pack" until the owner changes it to "posted"
 *   tracking_number, tracking_url, carrier   optional, added by the owner
 *
 * An order here IS its payment, so one payment can never become two orders.
 * Nothing in this file posts anything, refunds or charges. The owner marks
 * an order posted where the payment is.
 */
import {
  commerceMode,
  getStripeConfig,
  record,
  stripeCall,
} from "../../stripe";
import {
  SupplierRefusedError,
  SupplierUnavailableError,
  type Env,
  type Supplier,
  type SupplierOrder,
} from "../types";

/** How far back the list is read, and the most pages of a hundred. */
const LIST_DAYS = 15;
const LIST_PAGES = 20;

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const isIntent = (value: unknown): value is string =>
  typeof value === "string" && /^pi_[A-Za-z0-9]+$/.test(value);

/** A payment as an order on the list, or null when it is not on it. */
export function readManualOrder(input: unknown): SupplierOrder | null {
  const intent = record(input);
  const metadata = record(intent.metadata);
  const reference = text(metadata.fulfilment_ref);
  if (!isIntent(intent.id) || !reference) return null;
  const posted = metadata.fulfilment_status === "posted";
  return {
    id: intent.id,
    externalId: reference,
    // "draft" is the interface's word for "waiting for the owner".
    status: posted ? "fulfilled" : "draft",
    created: Number(intent.created) || 0,
    costTotal: null,
    currency: null,
    shipments: posted
      ? [
          {
            id: "1",
            carrier: text(metadata.carrier),
            trackingNumber: text(metadata.tracking_number),
            trackingUrl: text(metadata.tracking_url),
          },
        ]
      : [],
  };
}

/** Null until payments are connected: there is nowhere to keep the list. */
export function manualSupplier(
  env: Env,
  fetchImpl: typeof fetch,
): Supplier | null {
  if (commerceMode(env) !== "stripe") return null;
  const stripe = () => getStripeConfig(env);
  const read = async (id: number | string) =>
    isIntent(id)
      ? readManualOrder(
          await stripeCall(
            `/v1/payment_intents/${id}`,
            null,
            stripe(),
            fetchImpl,
          ),
        )
      : null;
  return {
    name: "manual",
    label: "your own stock",
    charges: false,
    noteKey: null,
    needsPayment: true,
    match(lines) {
      for (const line of lines)
        if (!line.productId || line.quantity < 1) return { unmatched: line };
      return { items: lines.map((line) => ({ ...line })) };
    },
    // The owner packs it: nothing is charged, so there is nothing to estimate.
    estimate: () => Promise.resolve({ total: null, currency: null }),
    async find(externalId, order) {
      if (!order.paymentIntent) return null;
      const found = await read(order.paymentIntent);
      return found?.externalId === externalId ? found : null;
    },
    async createDraft(externalId, _recipient, items, order) {
      if (!isIntent(order.paymentIntent))
        throw new SupplierRefusedError("The payment has no id to note.", 400);
      const existing = await read(order.paymentIntent);
      if (existing)
        throw new SupplierRefusedError("This payment is already listed.", 409);
      const count = items.reduce((sum, item) => sum + item.quantity, 0);
      return readManualOrder(
        await stripeCall(
          `/v1/payment_intents/${order.paymentIntent}`,
          new URLSearchParams({
            "metadata[fulfilment_ref]": externalId,
            "metadata[fulfilment_status]": "to-pack",
            "metadata[fulfilment_items]": String(count),
          }),
          stripe(),
          fetchImpl,
        ),
      );
    },
    get: read,
    async list() {
      // Only what the sweep and the daily limits look at: the last two weeks.
      // Every page is read, because a search has no promised order.
      const since = Math.floor(Date.now() / 1000) - LIST_DAYS * 86_400;
      const query = encodeURIComponent(
        `-metadata['fulfilment_ref']:null AND created>${since}`,
      );
      const found: SupplierOrder[] = [];
      let next = "";
      for (let page = 0; page < LIST_PAGES; page += 1) {
        const result = await stripeCall(
          `/v1/payment_intents/search?query=${query}&limit=100${next ? `&page=${encodeURIComponent(next)}` : ""}`,
          null,
          stripe(),
          fetchImpl,
        );
        for (const entry of Array.isArray(result.data) ? result.data : []) {
          const order = readManualOrder(entry);
          if (order) found.push(order);
        }
        next =
          result.has_more === true && typeof result.next_page === "string"
            ? result.next_page
            : "";
        if (!next) return found.sort((a, b) => b.created - a.created);
      }
      // More than the pages allow in two weeks: say so, never count short.
      throw new SupplierUnavailableError(
        "There are too many orders on the list to read in one go.",
      );
    },
  };
}
