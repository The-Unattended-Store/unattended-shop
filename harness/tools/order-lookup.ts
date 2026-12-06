import { externalIdFor } from "../../src/lib/handoff";
import { orderReference } from "../../src/lib/order-ref";
import { printerOrders, stripeList, type Source } from "../lib/sources";
import { zonedDate } from "../lib/time";

/**
 * Order look-up for support triage: given the address a customer wrote from,
 * what did they buy and what state is it in. Status only. It returns no
 * postal address, no card details and nothing the agent could act on; it
 * exists so a drafted reply can be accurate.
 */
type Env = Record<string, string | undefined>;

export type OrderStatus = {
  /** The day it was paid, in the shop's timezone. */
  date: string;
  kind: "kit" | "tees";
  /** What was ordered, e.g. "1x sample-two-tee M". Empty for the kit. */
  items: string;
  paid: boolean;
  refunded: boolean;
  /** Total paid in NZ cents. */
  total: number;
  /** The order reference the customer was shown: the end of the payment session id. */
  reference: string;
  /**
   * Tee orders only: where it is at the printer. "draft" means it is waiting
   * for the owner to confirm and has not been printed. "not at the printer"
   * means the printer has no record of it. "unknown" means the printer could
   * not be asked.
   */
  printer?: string;
  /** The parcel's tracking link, once the printer has shipped it. For a reply to this customer only. */
  tracking?: string | null;
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export async function lookupOrders(
  email: string,
  zone: string,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<OrderStatus[]>> {
  const address = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(address))
    return { available: false, reason: "that is not an email address" };
  const sessions = await stripeList(
    "/v1/checkout/sessions",
    `customer_details%5Bemail%5D=${encodeURIComponent(address)}&expand%5B%5D=data.payment_intent.latest_charge`,
    env,
    fetchImpl,
  );
  if (!sessions.available) return sessions;
  const complete = sessions.value.filter(
    (session) => session.status === "complete",
  );
  const hasTees = complete.some(
    (session) => record(session.metadata).kind !== "digital",
  );
  const printed = hasTees ? await printerOrders(env, fetchImpl) : null;
  return {
    available: true,
    value: complete.map((session) => {
      const metadata = record(session.metadata);
      const charge = record(record(session.payment_intent).latest_charge);
      const status: OrderStatus = {
        date: zonedDate(new Date(Number(session.created) * 1000), zone),
        kind: metadata.kind === "digital" ? "kit" : "tees",
        items: typeof metadata.pack_list === "string" ? metadata.pack_list : "",
        paid: session.payment_status === "paid",
        refunded: charge.refunded === true,
        total: Number(session.amount_total) || 0,
        reference: orderReference(String(session.id ?? "")),
      };
      if (status.kind === "tees") {
        const order = printed?.available
          ? printed.value.find(
              (candidate) =>
                candidate.externalId === externalIdFor(String(session.id)),
            )
          : undefined;
        status.printer = !printed?.available
          ? "unknown"
          : (order?.status ?? "not at the printer");
        status.tracking =
          order?.shipments[order.shipments.length - 1]?.trackingUrl ?? null;
      }
      return status;
    }),
  };
}
