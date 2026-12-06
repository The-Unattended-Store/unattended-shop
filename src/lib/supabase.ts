import { externalIdFor } from "./handoff";
import { KIT } from "./kit";
import { orderReference } from "./order-ref";
import type { SupplierOrder } from "./fulfilment/types";
import { normaliseEmail } from "./resend";
import { SITE } from "./site";
import { isSessionId } from "./stripe";

/**
 * A copy of customers and orders in the shop's own database, so that a
 * support case can be tied to an order without going back to Stripe.
 *
 * Stripe and Printful stay the record. This is a copy, written by plain code
 * after the real work is done, and it is allowed to fail: every function here
 * that writes returns what happened and never throws, so a database that is
 * down or not set up can never fail a payment or a hand-off. The copy can be
 * rebuilt at any time with `npm run harness -- sync-orders`.
 *
 * What is copied: email, name, what was ordered, the amount, the status and
 * the tracking link. Never a postal address, a phone number or a card detail.
 * The tables and who may read them are in supabase/migrations/.
 */
type Env = Record<string, string | undefined>;

export type SupabaseConfig = { url: string; key: string };

/** Null when the database is not connected. */
export function getSupabaseConfig(
  env: Env = process.env,
): SupabaseConfig | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, "") ?? "";
  const key =
    env.SUPABASE_SECRET_KEY?.trim() ||
    env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "";
  if (!key || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)) return null;
  return { url, key };
}

export type OrderStatus =
  "paid" | "with_printer" | "shipped" | "held" | "refunded";

export type OrderItem = {
  design: string;
  size: string | null;
  quantity: number;
};

export type OrderRow = {
  reference: string;
  customer_email: string;
  customer_name: string | null;
  kind: "tees" | "kit";
  items: OrderItem[];
  amount_total: number;
  currency: string;
  status: OrderStatus;
  stripe_session_id: string;
  stripe_payment_intent: string | null;
  livemode: boolean;
  printful_external_id: string | null;
  printful_order_id: number | null;
  tracking_url: string | null;
  ordered_at: string;
};

export type WriteResult =
  | { state: "not-configured" }
  | { state: "skipped"; reason: string }
  | { state: "written" }
  | { state: "failed"; reason: string };

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown, max: number) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

const httpsUrl = (value: unknown): string | null => {
  try {
    return typeof value === "string" && new URL(value).protocol === "https:"
      ? value
      : null;
  } catch {
    return null;
  }
};

/** The supplier's order id, when it is a number: the column holds nothing else. */
const numericId = (order: SupplierOrder) =>
  typeof order.id === "number" ? order.id : null;

/** Where an order is, from the printer's own word for it. */
export function statusFromPrinter(order: SupplierOrder): OrderStatus {
  const tracking = order.shipments.some((shipment) => shipment.trackingUrl);
  switch (order.status) {
    case "fulfilled":
      return "shipped";
    case "partial":
      return tracking ? "shipped" : "with_printer";
    case "draft":
    case "pending":
    case "inprocess":
      return "with_printer";
    default:
      // failed, canceled, onhold or anything new: a person has to look.
      return "held";
  }
}

const trackingFrom = (order: SupplierOrder) =>
  httpsUrl(order.shipments[order.shipments.length - 1]?.trackingUrl);

/**
 * The row for one paid Stripe checkout session, or null when the session is
 * not a paid order with an email address. Only the fields named here are
 * read; the delivery address on the session is never touched.
 */
export function orderRow(
  session: Record<string, unknown>,
  lines: { productId: string; size: string; quantity: number }[],
  progress: { status?: OrderStatus; printer?: SupplierOrder | null } = {},
): OrderRow | null {
  const id = session.id;
  if (!isSessionId(id) || session.payment_status !== "paid") return null;
  const details = record(session.customer_details);
  const email = normaliseEmail(details.email);
  if (!email) return null;
  const kind = record(session.metadata).kind === "digital" ? "kit" : "tees";
  const intent = session.payment_intent;
  const charge = record(record(intent).latest_charge);
  const printer = progress.printer ?? null;
  const status: OrderStatus =
    charge.refunded === true
      ? "refunded"
      : printer
        ? statusFromPrinter(printer)
        : (progress.status ?? "paid");
  return {
    reference: orderReference(id),
    customer_email: email,
    customer_name: text(details.name, 200),
    kind,
    items:
      kind === "kit"
        ? [{ design: KIT.id, size: null, quantity: 1 }]
        : lines
            .filter((line) => line.productId && line.quantity > 0)
            .map((line) => ({
              design: line.productId,
              size: line.size || null,
              quantity: line.quantity,
            })),
    amount_total: Number(session.amount_total) || 0,
    currency: (text(session.currency, 3) ?? SITE.currency).toLowerCase(),
    status,
    stripe_session_id: id,
    stripe_payment_intent:
      typeof intent === "string" ? intent : text(record(intent).id, 100),
    livemode: session.livemode === true,
    printful_external_id: kind === "tees" ? externalIdFor(id) : null,
    printful_order_id: printer ? numericId(printer) : null,
    tracking_url: printer ? trackingFrom(printer) : null,
    ordered_at: new Date((Number(session.created) || 0) * 1000).toISOString(),
  };
}

/** One call to a database function. Never throws. */
async function call(
  name: string,
  args: Record<string, unknown>,
  env: Env,
  fetchImpl: typeof fetch,
): Promise<WriteResult> {
  const config = getSupabaseConfig(env);
  if (!config) return { state: "not-configured" };
  try {
    const response = await fetchImpl(`${config.url}/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: {
        apikey: config.key,
        Authorization: `Bearer ${config.key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(args),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5_000),
    });
    // The reply's body can repeat what was sent, so it is never read or logged.
    return response.ok
      ? { state: "written" }
      : { state: "failed", reason: `the database answered ${response.status}` };
  } catch {
    return { state: "failed", reason: "the database could not be reached" };
  }
}

export type CopyDeps = { env?: Env; fetchImpl?: typeof fetch };

/** Adds or refreshes one order and its customer. `force` lets a full re-read replace a later status. */
export function recordOrder(
  row: OrderRow | null,
  deps: CopyDeps & { force?: boolean } = {},
): Promise<WriteResult> {
  if (!row)
    return Promise.resolve({
      state: "skipped",
      reason: "not a paid order with an email address",
    });
  return call(
    "record_order",
    { p_order: row, p_force: deps.force === true },
    deps.env ?? process.env,
    deps.fetchImpl ?? fetch,
  );
}

/** Records what the printer now says about an order. */
export function recordProgress(
  order: SupplierOrder,
  deps: CopyDeps = {},
): Promise<WriteResult> {
  if (!order.externalId)
    return Promise.resolve({
      state: "skipped",
      reason: "not one of our orders",
    });
  return call(
    "set_order_progress",
    {
      p_printful_external_id: order.externalId,
      p_printful_order_id: numericId(order),
      p_status: statusFromPrinter(order),
      p_tracking_url: trackingFrom(order),
    },
    deps.env ?? process.env,
    deps.fetchImpl ?? fetch,
  );
}

/** Marks the order paid for by this payment as refunded. */
export function recordRefund(
  paymentIntent: unknown,
  deps: CopyDeps = {},
): Promise<WriteResult> {
  if (
    typeof paymentIntent !== "string" ||
    !/^pi_[A-Za-z0-9]+$/.test(paymentIntent)
  )
    return Promise.resolve({
      state: "skipped",
      reason: "no payment reference",
    });
  return call(
    "set_order_refunded",
    { p_stripe_payment_intent: paymentIntent },
    deps.env ?? process.env,
    deps.fetchImpl ?? fetch,
  );
}

/** A log line for a write: what happened, never what was written. */
export const supabaseLog = (what: string, result: WriteResult) =>
  `[supabase] ${JSON.stringify({ what, ...result })}`;
