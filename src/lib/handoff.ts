/**
 * Order hand-off. Plain code, no agent.
 *
 * A paid order for something physical becomes an UNCONFIRMED order with the
 * shop's supplier (src/lib/fulfilment/): a draft at the printer, or a line on
 * the owner's own pack-and-post list. Nothing is made, posted or charged
 * until the owner acts. Nothing here confirms, cancels or pays.
 *
 * What stops runaway orders:
 *   - an order is only ever created from one Stripe session that this server
 *     has re-read from Stripe and found paid;
 *   - the supplier's order carries an external id made from that session, and
 *     the supplier must refuse a second one, so one payment cannot become two;
 *   - it is created unconfirmed;
 *   - the limits below are checked and any breach is flagged for the owner.
 *     They sit here, above the supplier, and no supplier can change them.
 *
 * The customer's address goes from Stripe to the supplier inside this
 * function. It is never logged and never passes through an agent.
 */
import { createHash } from "node:crypto";
import {
  getSupplier,
  SupplierRefusedError,
  type ProviderName,
  type Recipient,
  type Supplier,
  type SupplierOrder,
} from "./fulfilment";
import { TABLE_PROVIDER, type VariantMap } from "./fulfilment/kit-suppliers";
import { SITE } from "./site";
import {
  getStripeConfig,
  isSessionId,
  record,
  stripeCall,
  type StripeConfig,
} from "./stripe";

type Env = Record<string, string | undefined>;

export type { VariantMap };

export type Limits = {
  /** The most items in one order. */
  maxItems: number;
  /** The most the supplier may charge for one order, in cents. */
  maxCost: number;
  /** The supplier's charge as a share of what the customer paid. */
  maxCostShare: number;
  /** The most orders, and the most cost, handed off in one day. */
  maxOrdersPerDay: number;
  maxDailyCost: number;
  /** The currency the supplier's charges are expected in. */
  currency: string;
};

const number = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return value?.trim() && Number.isFinite(parsed) && parsed > 0
    ? parsed
    : fallback;
};

/**
 * A limit's setting: HANDOFF_<name>, or the older PRINTFUL_<name> that the
 * same setting had before there was more than one supplier.
 */
const setting = (env: Env, name: string) =>
  env[`HANDOFF_${name}`]?.trim()
    ? env[`HANDOFF_${name}`]
    : env[`PRINTFUL_${name}`];

/** The limits, with the owner's settings where given. All amounts in cents. */
export const getLimits = (env: Env = process.env): Limits => ({
  maxItems: number(setting(env, "MAX_ITEMS"), 6),
  maxCost: number(setting(env, "MAX_COST_CENTS"), 12_000),
  maxCostShare: number(setting(env, "MAX_COST_SHARE"), 0.75),
  maxOrdersPerDay: number(setting(env, "MAX_ORDERS_PER_DAY"), 10),
  maxDailyCost: number(setting(env, "MAX_DAILY_COST_CENTS"), 50_000),
  currency: (setting(env, "CURRENCY")?.trim() || SITE.currency).toUpperCase(),
});

/** Our reference on the supplier's order: 32 characters made from the Stripe session id. */
export const externalIdFor = (sessionId: string) =>
  createHash("sha256").update(sessionId, "utf8").digest("hex").slice(0, 32);

export type HandoffResult =
  /** The supplier is not connected: nothing was attempted. */
  | { state: "not-configured" }
  /** Not a paid order for something physical, so there is nothing to hand off. */
  | { state: "skipped"; reason: string }
  /** The supplier already has this order. Nothing was created. */
  | { state: "exists"; order: SupplierOrder["id"]; status: string }
  /** An unconfirmed order was created. `flags` lists any limit it breaches. */
  | {
      state: "drafted";
      order: SupplierOrder["id"];
      cost: number | null;
      flags: string[];
    }
  /** It could not be created and trying again will not help. The owner must look. */
  | { state: "held"; reason: string };

export type HandoffDeps = {
  env?: Env;
  fetchImpl?: typeof fetch;
  /** A product table, for the supplier that reads one (Printful, in the paid kit). */
  map?: VariantMap;
  /** The supplier to use. Left out, it is the one in shop.config.json. */
  provider?: ProviderName;
  now?: Date;
};

/** The shop's supplier for these settings, or null when it is not connected. */
export function supplierFor(deps: HandoffDeps = {}): Supplier | null {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  // A table handed in (by a test) is used as given.
  if (
    deps.map &&
    TABLE_PROVIDER &&
    (deps.provider ?? TABLE_PROVIDER.name) === TABLE_PROVIDER.name
  )
    return TABLE_PROVIDER.build(env, fetchImpl, deps.map);
  return getSupplier(env, fetchImpl, deps.provider);
}

const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The delivery details Stripe collected, in the shape a supplier is given. Null if incomplete. */
export function recipientFrom(
  session: Record<string, unknown>,
): Recipient | null {
  // Stripe has kept shipping details in two places across API versions.
  const shipping = record(
    record(session.collected_information).shipping_details ??
      session.shipping_details,
  );
  const address = record(shipping.address);
  const recipient: Recipient = {
    name: str(shipping.name),
    address1: str(address.line1),
    city: str(address.city),
    country_code: str(address.country).toUpperCase(),
    zip: str(address.postal_code),
  };
  if (str(address.line2)) recipient.address2 = str(address.line2);
  if (str(address.state)) recipient.state_code = str(address.state);
  const phone = str(record(session.customer_details).phone);
  if (phone) recipient.phone = phone;
  return recipient.name &&
    recipient.address1 &&
    recipient.city &&
    recipient.zip &&
    /^[A-Z]{2}$/.test(recipient.country_code)
    ? recipient
    : null;
}

/** The order's lines, read from Stripe (not from the browser, and not from a summary that may be cut short). */
export async function linesFrom(
  sessionId: string,
  stripe: StripeConfig,
  fetchImpl: typeof fetch,
): Promise<{ productId: string; size: string; quantity: number }[]> {
  const page = await stripeCall(
    `/v1/checkout/sessions/${sessionId}/line_items?limit=100&expand[]=data.price.product`,
    null,
    stripe,
    fetchImpl,
  );
  return (Array.isArray(page.data) ? page.data : []).map((entry) => {
    const item = record(entry);
    const metadata = record(record(record(item.price).product).metadata);
    return {
      productId: str(metadata.product_id),
      size: str(metadata.size),
      quantity: Number(item.quantity) || 0,
    };
  });
}

/**
 * Hands one paid Stripe session to the shop's supplier as an unconfirmed order.
 *
 * Safe to call any number of times for the same session. Throws
 * SupplierUnavailableError or StripeCheckoutError when a service cannot be
 * reached, so the caller can try again later.
 */
export async function handOffOrder(
  sessionId: string,
  deps: HandoffDeps = {},
): Promise<HandoffResult> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const supplier = supplierFor(deps);
  if (!supplier) return { state: "not-configured" };
  if (!isSessionId(sessionId))
    return { state: "skipped", reason: "not a checkout session" };
  const stripe = getStripeConfig(env);

  // 1. Re-read the session. The webhook's copy is never trusted on its own.
  const session = await stripeCall(
    `/v1/checkout/sessions/${sessionId}`,
    null,
    stripe,
    fetchImpl,
  );
  const metadata = record(session.metadata);
  if (session.payment_status !== "paid")
    return { state: "skipped", reason: "not paid" };
  if (metadata.kind === "digital")
    return { state: "skipped", reason: "not a tee order" };
  if (session.livemode !== stripe.live)
    return { state: "skipped", reason: "from the other Stripe mode" };
  const intent = str(session.payment_intent);
  const context = {
    sessionId,
    paymentIntent: /^pi_[A-Za-z0-9]+$/.test(intent) ? intent : null,
  };

  // A supplier that keeps its list on the payment cannot list an order that
  // had no payment. Say exactly that, so the owner knows where to find it.
  if (supplier.needsPayment && !context.paymentIntent)
    return {
      state: "held",
      reason:
        "nothing was charged for this order, so it is not on the list: find it in Stripe by its checkout and pack it from there",
    };

  // 2. One payment, one order.
  const externalId = externalIdFor(sessionId);
  const existing = await supplier.find(externalId, context);
  if (existing)
    return { state: "exists", order: existing.id, status: existing.status };

  // 3. Match every line to a product the supplier has. Never guess.
  const lines = await linesFrom(sessionId, stripe, fetchImpl);
  if (!lines.length) return { state: "held", reason: "the order has no lines" };
  const matched = supplier.match(lines);
  if ("unmatched" in matched) {
    const line = matched.unmatched;
    return {
      state: "held",
      reason:
        `no ${supplier.label} product is set up for ${line.productId || "an item"} ${line.size}`.trim(),
    };
  }
  const items = matched.items;
  const recipient = recipientFrom(session);
  if (!recipient)
    return { state: "held", reason: "the delivery address is incomplete" };

  // 4. Cost and limits. A breach does not stop the order (unconfirmed, it
  //    costs nothing); it is flagged so the owner sees it before confirming.
  const limits = getLimits(env);
  const flags: string[] = [];
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  if (count > limits.maxItems)
    flags.push(`${count} items, over the limit of ${limits.maxItems}`);
  let cost: number | null = null;
  // A supplier that charges nothing for an order has no cost to check.
  if (supplier.charges)
    try {
      const estimate = await supplier.estimate(recipient, items, context);
      cost = estimate.total;
      const paid = Number(session.amount_total) || 0;
      if (estimate.currency !== limits.currency || cost === null)
        flags.push(
          `cost could not be checked (currency ${estimate.currency ?? "unknown"})`,
        );
      else {
        if (cost > limits.maxCost)
          flags.push("cost is over the per-order limit");
        if (cost > paid * limits.maxCostShare)
          flags.push("cost is too large a share of what the customer paid");
      }
    } catch (error) {
      if (!(error instanceof SupplierRefusedError)) throw error;
      // The supplier will not price it: usually the address. Trying again will not help.
      return {
        state: "held",
        reason: "the printer refused the address or the items",
      };
    }
  const today = await todaysOrders(supplier, deps.now ?? new Date());
  if (today.count + 1 > limits.maxOrdersPerDay)
    flags.push("over the daily limit on orders");
  if (cost !== null && today.cost + cost > limits.maxDailyCost)
    flags.push("over the daily limit on cost");

  // 5. Create it unconfirmed: nothing is made and nothing is charged.
  let order: SupplierOrder | null;
  try {
    order = await supplier.createDraft(externalId, recipient, items, context);
  } catch (error) {
    if (!(error instanceof SupplierRefusedError)) throw error;
    // If two calls raced, the other one made it. Otherwise it was refused.
    const raced = await supplier.find(externalId, context);
    if (raced)
      return { state: "exists", order: raced.id, status: raced.status };
    return { state: "held", reason: "the printer refused the order" };
  }
  if (!order)
    return { state: "held", reason: "the printer's reply could not be read" };

  // 6. Write the supplier's order id onto the Stripe payment, so either record
  //    can be found from the other. Not essential, so a failure is only noted.
  if (supplier.noteKey && context.paymentIntent) {
    try {
      await stripeCall(
        `/v1/payment_intents/${context.paymentIntent}`,
        new URLSearchParams({
          [`metadata[${supplier.noteKey}]`]: String(order.id),
        }),
        stripe,
        fetchImpl,
      );
    } catch {
      flags.push("the order id could not be noted on the Stripe payment");
    }
  }
  return { state: "drafted", order: order.id, cost, flags };
}

/** How many orders, and how much cost, the supplier has from this shop in the last 24 hours. */
async function todaysOrders(
  supplier: Supplier,
  now: Date,
): Promise<{ count: number; cost: number }> {
  const since = now.getTime() / 1000 - 86_400;
  const recent = (await supplier.list()).filter(
    (order) => order.created >= since && order.status !== "canceled",
  );
  return {
    count: recent.length,
    cost: recent.reduce((sum, order) => sum + (order.costTotal ?? 0), 0),
  };
}

/** A line for the server log. Never the address, the name or the email. */
export const handoffLog = (sessionId: unknown, result: HandoffResult) =>
  `[handoff] ${JSON.stringify({ session: sessionId, ...result })}`;
