import {
  CURRENCY,
  CURRENCY_CODE,
  formatMoney,
  getProduct,
} from "./core-catalog";
import { getSendConfig, orderEmail, sendEmail } from "./email";
import { linesFrom } from "./handoff";
import { orderReference, showReference } from "./order-ref";
import { normaliseEmail } from "./resend";
import { SITE, siteUrl } from "./site";
import { getStripeConfig, isSessionId, record } from "./stripe";

type Env = Record<string, string | undefined>;

export type OrderEmailResult =
  /** ORDER_EMAIL is not on, or sending is not set up. Nothing was attempted. */
  | "off"
  | "emailed"
  /** Switched on, but this session cannot be emailed (no address, not paid, not a tee order). */
  | "not-emailed";

const cents = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : null;

/**
 * Called by the Stripe webhook for a paid tee order. Sends the "we have your
 * order" email when the owner has switched it on (ORDER_EMAIL).
 *
 * What was bought and what was paid are read from Stripe, not from the
 * browser. The idempotency key means Stripe sending the event twice cannot
 * send the email twice. Throws if Stripe or the email service cannot be
 * reached; the caller decides what that means.
 */
export async function confirmOrder(
  session: Record<string, unknown>,
  env: Env = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<OrderEmailResult> {
  const send = getSendConfig("order-confirmation", env);
  if (!send) return "off";
  const to = normaliseEmail(record(session.customer_details).email);
  const total = cents(session.amount_total);
  if (
    !to ||
    total === null ||
    !isSessionId(session.id) ||
    session.payment_status !== "paid" ||
    String(session.currency).toLowerCase() !== CURRENCY_CODE
  )
    return "not-emailed";
  const lines = (await linesFrom(session.id, getStripeConfig(env), fetchImpl))
    .map((line) => {
      const product = getProduct(line.productId);
      return product && line.quantity > 0
        ? `${product.name}, ${line.size} \u00d7 ${line.quantity}`
        : null;
    })
    .filter((line): line is string => line !== null);
  if (!lines.length) return "not-emailed";
  const shipping = cents(record(session.total_details).amount_shipping) ?? 0;
  const base = siteUrl(env);
  await sendEmail(
    orderEmail(to, SITE.name, {
      reference: showReference(orderReference(session.id)),
      lines,
      shipping: shipping === 0 ? "Free" : formatMoney(shipping),
      total: `${formatMoney(total)} ${CURRENCY}`,
      shippingPage: `${base}/shipping`,
      returnsPage: `${base}/returns`,
    }),
    `order-confirmation/${session.id}`,
    send,
    fetchImpl,
  );
  return "emailed";
}
