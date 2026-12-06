/**
 * The hourly sweep and the "shipped" notice. Plain code, no agent.
 *
 * The sweep catches anything the Stripe webhook missed: it looks at recent
 * paid orders, hands off any that the supplier does not have yet, and reports
 * what needs a person. The report holds counts, ages and states only.
 */
import { recordProgress, supabaseLog } from "./supabase";
import { getSendConfig, sendEmail, shippingEmail } from "./email";
import { SupplierUnavailableError } from "./fulfilment";
import { handOffOrder, supplierFor, type HandoffDeps } from "./handoff";
import { normaliseEmail } from "./resend";
import { SITE } from "./site";
import {
  commerceMode,
  getStripeConfig,
  record,
  stripeCall,
  StripeCheckoutError,
} from "./stripe";

export type SweepProblem = {
  kind:
    | "not-handed-off"
    | "held"
    | "flagged"
    | "printer-failed"
    | "printer-on-hold";
  /** Hours since the order was paid or created. */
  ageHours: number;
  detail: string;
};

export type SweepReport = {
  ok: boolean;
  /** False when the printer or live payments are not connected: nothing was checked. */
  configured: boolean;
  /** Paid tee orders seen in the last three days. */
  checked: number;
  /** Drafts this sweep created because the webhook had not. */
  handedOff: number;
  /** Drafts at the printer waiting for the owner to confirm. Not a problem; a to-do. */
  toConfirm: number;
  problems: SweepProblem[];
};

const HOUR = 3_600_000;

export async function runSweep(deps: HandoffDeps = {}): Promise<SweepReport> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? new Date();
  const report: SweepReport = {
    ok: true,
    configured: false,
    checked: 0,
    handedOff: 0,
    toConfirm: 0,
    problems: [],
  };
  const supplier = supplierFor(deps);
  if (!supplier || commerceMode(env) !== "stripe") return report;
  report.configured = true;
  const stripe = getStripeConfig(env);
  const hours = (from: number) =>
    Math.max(0, Math.round((now.getTime() - from) / HOUR));

  const since = Math.floor(now.getTime() / 1000) - 3 * 86_400;
  const page = await stripeCall(
    `/v1/checkout/sessions?status=complete&limit=100&created%5Bgte%5D=${since}`,
    null,
    stripe,
    fetchImpl,
  );
  for (const entry of Array.isArray(page.data) ? page.data : []) {
    const session = record(entry);
    if (
      session.payment_status !== "paid" ||
      record(session.metadata).kind === "digital"
    )
      continue;
    report.checked += 1;
    const age = hours(Number(session.created) * 1000);
    try {
      const result = await handOffOrder(String(session.id), deps);
      if (result.state === "drafted") {
        report.handedOff += 1;
        for (const flag of result.flags)
          report.problems.push({
            kind: "flagged",
            ageHours: age,
            detail: flag,
          });
      } else if (result.state === "held")
        report.problems.push({
          kind: "held",
          ageHours: age,
          detail: result.reason,
        });
    } catch (error) {
      if (
        !(error instanceof SupplierUnavailableError) &&
        !(error instanceof StripeCheckoutError)
      )
        throw error;
      // A young order gets another try next hour. An old one needs a person.
      if (age >= 1)
        report.problems.push({
          kind: "not-handed-off",
          ageHours: age,
          detail: "paid, but the printer could not be reached",
        });
    }
  }

  for (const order of await supplier.list()) {
    const age = hours(order.created * 1000);
    if (age > 14 * 24) continue;
    if (order.status === "draft") report.toConfirm += 1;
    else if (order.status === "failed")
      report.problems.push({
        kind: "printer-failed",
        ageHours: age,
        detail: "the printer could not process an order",
      });
    else if (order.status === "onhold")
      report.problems.push({
        kind: "printer-on-hold",
        ageHours: age,
        detail: "the printer has put an order on hold",
      });
  }
  report.ok = report.problems.length === 0;
  return report;
}

export type ShippedResult =
  | { state: "ignored"; reason: string }
  | {
      state: "noted";
      order: number | string;
      status: string;
      emailed: boolean;
    };

/**
 * Called when the supplier says something happened to an order. The message
 * itself is not believed: the order is read again from the supplier, and only
 * what it says then is used. The customer is emailed only if the owner
 * has switched SHIPPING_EMAIL on, and never twice for the same parcel.
 */
export async function noteOrderEvent(
  orderId: unknown,
  deps: HandoffDeps = {},
): Promise<ShippedResult> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const supplier = supplierFor(deps);
  if (!supplier) return { state: "ignored", reason: "printer not connected" };
  if (typeof orderId !== "number" || !Number.isInteger(orderId) || orderId < 1)
    return { state: "ignored", reason: "no order id" };
  const order = await supplier.get(orderId);
  if (!order) return { state: "ignored", reason: "no such order" };
  // Keep the database copy in step. It never throws and never changes what
  // happens next.
  const copied = await recordProgress(order, { env, fetchImpl });
  if (copied.state !== "not-configured")
    console.log(supabaseLog("progress", copied));
  const shipment = order.shipments[order.shipments.length - 1];
  const send = getSendConfig("shipping", env);
  if (!send || !shipment || commerceMode(env) !== "stripe")
    return {
      state: "noted",
      order: order.id,
      status: order.status,
      emailed: false,
    };

  // Find who to tell: the Stripe payment that carries this Printful order id.
  const stripe = getStripeConfig(env);
  const query = encodeURIComponent(
    `metadata['printful_order_id']:'${order.id}'`,
  );
  const found = await stripeCall(
    `/v1/payment_intents/search?query=${query}&limit=1`,
    null,
    stripe,
    fetchImpl,
  );
  const intent = record(Array.isArray(found.data) ? found.data[0] : null).id;
  if (typeof intent !== "string" || !/^pi_[A-Za-z0-9]+$/.test(intent))
    return {
      state: "noted",
      order: order.id,
      status: order.status,
      emailed: false,
    };
  const sessions = await stripeCall(
    `/v1/checkout/sessions?payment_intent=${intent}&limit=1`,
    null,
    stripe,
    fetchImpl,
  );
  const to = normaliseEmail(
    record(
      record(Array.isArray(sessions.data) ? sessions.data[0] : null)
        .customer_details,
    ).email,
  );
  if (!to)
    return {
      state: "noted",
      order: order.id,
      status: order.status,
      emailed: false,
    };
  await sendEmail(
    shippingEmail(to, SITE.name, {
      url: shipment.trackingUrl,
      number: shipment.trackingNumber,
      carrier: shipment.carrier,
    }),
    `shipping/${order.id}/${shipment.id}`,
    send,
    fetchImpl,
  );
  return {
    state: "noted",
    order: order.id,
    status: order.status,
    emailed: true,
  };
}
