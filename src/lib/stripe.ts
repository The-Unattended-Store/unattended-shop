import { createHmac, timingSafeEqual } from "node:crypto";
import {
  CURRENCY_CODE,
  getProduct,
  SHIPPING,
  type CartLine,
} from "./core-catalog";
import { calculateTotals, type Country } from "./commerce";
import { KIT } from "./kit";

/**
 * Stripe-hosted Checkout, called over Stripe's REST API with fetch so there is
 * no SDK to keep in step. Card details never touch this site: the customer
 * pays on checkout.stripe.com and Stripe sends a signed webhook afterwards.
 *
 * Keys come only from the environment. With no STRIPE_SECRET_KEY the shop
 * stays in demo mode, which takes no payment and creates no order.
 */
type Env = Record<string, string | undefined>;
export type CommerceMode = "demo" | "stripe";

export class CommerceConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommerceConfigurationError";
  }
}
export class StripeCheckoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StripeCheckoutError";
  }
}
export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

/** Demo unless a Stripe key is present. COMMERCE_MODE=demo forces demo even with keys set. */
export function commerceMode(env: Env = process.env): CommerceMode {
  if (env.COMMERCE_MODE === "demo") return "demo";
  return env.STRIPE_SECRET_KEY?.trim() ? "stripe" : "demo";
}

export type StripeConfig = { secretKey: string; live: boolean };

/**
 * Test keys work as soon as they are set. A live key is refused unless
 * STRIPE_ALLOW_LIVE=true is also set, so real payments cannot start by
 * pasting the wrong key.
 */
export function getStripeConfig(env: Env = process.env): StripeConfig {
  const secretKey = env.STRIPE_SECRET_KEY?.trim() ?? "";
  const match = /^(?:sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.exec(secretKey);
  if (!match)
    throw new CommerceConfigurationError(
      "STRIPE_SECRET_KEY is missing or is not a Stripe secret key.",
    );
  const live = match[1] === "live";
  if (live && env.STRIPE_ALLOW_LIVE !== "true")
    throw new CommerceConfigurationError(
      "A live Stripe key is set but STRIPE_ALLOW_LIVE is not true.",
    );
  return { secretKey, live };
}

const CHECKOUT_HOST = "checkout.stripe.com";

/**
 * Builds the Checkout Session request from an already-validated cart.
 * Names and amounts come from the catalogue; nothing here is client-supplied.
 * The address form is limited to the delivery country the customer chose,
 * so the shipping rate shown always matches where the parcel is going.
 */
export function buildSessionParams(
  lines: readonly CartLine[],
  country: Country,
  origin: string,
  env: Record<string, string | undefined> = process.env,
): URLSearchParams {
  const totals = calculateTotals(lines, country);
  const params = new URLSearchParams();
  params.set("mode", "payment");
  // Lets a buyer enter a promotion code on Stripe's page. The codes themselves
  // are made in the Stripe dashboard. Off unless switched on.
  if (env.STRIPE_PROMO_CODES === "true")
    params.set("allow_promotion_codes", "true");
  params.set(
    "success_url",
    `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
  );
  params.set("cancel_url", `${origin}/checkout/cancelled`);
  params.set("shipping_address_collection[allowed_countries][0]", country);
  params.set("phone_number_collection[enabled]", "true");
  params.set("metadata[delivery_country]", country);
  // The webhook reads this to decide who handles the order.
  params.set("metadata[kind]", "physical");
  const summary: string[] = [];
  lines.forEach((line, index) => {
    const product = getProduct(line.productId)!;
    const item = `line_items[${index}]`;
    const data = `${item}[price_data]`;
    params.set(`${item}[quantity]`, String(line.quantity));
    params.set(`${data}[currency]`, CURRENCY_CODE);
    params.set(`${data}[unit_amount]`, String(product.price));
    params.set(
      `${data}[product_data][name]`,
      product.sizes.length > 1
        ? `${product.name} (${line.size})`
        : product.name,
    );
    params.set(
      `${data}[product_data][description]`,
      product.checkoutNote ?? "",
    );
    params.set(`${data}[product_data][metadata][product_id]`, product.id);
    params.set(`${data}[product_data][metadata][size]`, line.size);
    summary.push(`${line.quantity}x ${product.id} ${line.size}`);
  });
  // Stripe caps metadata values at 500 characters; the line items hold the full order.
  params.set("metadata[pack_list]", summary.join("; ").slice(0, 500));
  const rate = "shipping_options[0][shipping_rate_data]";
  params.set(`${rate}[type]`, "fixed_amount");
  params.set(`${rate}[fixed_amount][amount]`, String(totals.shipping));
  params.set(`${rate}[fixed_amount][currency]`, CURRENCY_CODE);
  params.set(
    `${rate}[display_name]`,
    totals.shipping === 0
      ? `Free shipping to ${SHIPPING[country].label}`
      : `Tracked shipping to ${SHIPPING[country].label}`,
  );
  return params;
}

/** Creates a Stripe Checkout Session and returns the hosted payment page URL. */
export async function createCheckoutSession(
  lines: readonly CartLine[],
  country: Country,
  origin: string,
  config: StripeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const totals = calculateTotals(lines, country);
  const session = await stripeCall(
    "/v1/checkout/sessions",
    buildSessionParams(lines, country, origin),
    config,
    fetchImpl,
  );
  // Stripe's total must equal ours; if it does not, do not send the customer on.
  if (
    session.amount_total !== totals.total ||
    session.currency !== CURRENCY_CODE
  )
    throw new StripeCheckoutError("The payment total did not match the bag.");
  return validateCheckoutUrl(session.url);
}

/**
 * One call to Stripe's REST API. A body makes it a POST; without one it is a
 * GET. Errors never carry transport details, which can include request data.
 */
export async function stripeCall(
  path: string,
  body: URLSearchParams | null,
  config: StripeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(`https://api.stripe.com${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Bearer ${config.secretKey}`,
        ...(body
          ? { "Content-Type": "application/x-www-form-urlencoded" }
          : {}),
      },
      ...(body ? { body: body.toString() } : {}),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new StripeCheckoutError("Could not reach the payment provider.");
  }
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new StripeCheckoutError(
      "The payment provider sent an unreadable reply.",
    );
  }
  if (!response.ok || !parsed || typeof parsed !== "object")
    throw new StripeCheckoutError("The payment provider refused the checkout.");
  return parsed as Record<string, unknown>;
}

/**
 * The kit is bought on its own: one item, no shipping, no delivery address.
 * The price comes from the code, never from the browser.
 */
export function buildKitSessionParams(origin: string): URLSearchParams {
  const params = new URLSearchParams();
  params.set("mode", "payment");
  params.set(
    "success_url",
    `${origin}/kit/thanks?session_id={CHECKOUT_SESSION_ID}`,
  );
  params.set("cancel_url", `${origin}/kit`);
  params.set("metadata[kind]", "digital");
  params.set("metadata[sku]", KIT.id);
  const data = "line_items[0][price_data]";
  params.set("line_items[0][quantity]", "1");
  params.set(`${data}[currency]`, CURRENCY_CODE);
  params.set(`${data}[unit_amount]`, String(KIT.price));
  params.set(`${data}[product_data][name]`, KIT.name);
  params.set(
    `${data}[product_data][description]`,
    "Digital download. Delivered as a licence link after payment.",
  );
  params.set(`${data}[product_data][metadata][product_id]`, KIT.id);
  return params;
}

/** Creates the Checkout Session for one kit and returns Stripe's payment page URL. */
export async function createKitCheckoutSession(
  origin: string,
  config: StripeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const session = await stripeCall(
    "/v1/checkout/sessions",
    buildKitSessionParams(origin),
    config,
    fetchImpl,
  );
  if (session.amount_total !== KIT.price || session.currency !== CURRENCY_CODE)
    throw new StripeCheckoutError("The payment total did not match the kit.");
  return validateCheckoutUrl(session.url);
}

const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]{8,250}$/;
/** True for something shaped like a Stripe Checkout Session id. */
export const isSessionId = (value: unknown): value is string =>
  typeof value === "string" && SESSION_ID.test(value);

export type KitPayment = {
  /** Stripe says the session is paid. */
  paid: boolean;
  /** The session was a kit purchase made in the same mode (test or live) as this server. */
  kit: boolean;
  /** The payment has since been refunded in full. */
  refunded: boolean;
};

export const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/**
 * Asks Stripe about one session. This is the only thing a download is ever
 * granted on: not the browser's word, and not the key alone.
 */
export async function getKitPayment(
  sessionId: string,
  config: StripeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<KitPayment> {
  if (!isSessionId(sessionId))
    throw new StripeCheckoutError("Not a checkout session.");
  const session = await stripeCall(
    `/v1/checkout/sessions/${sessionId}?expand[]=payment_intent.latest_charge`,
    null,
    config,
    fetchImpl,
  );
  const metadata = record(session.metadata);
  const charge = record(record(session.payment_intent).latest_charge);
  return {
    paid: session.payment_status === "paid",
    kit:
      metadata.kind === "digital" &&
      metadata.sku === KIT.id &&
      session.livemode === config.live,
    refunded: charge.refunded === true,
  };
}

/** Only an HTTPS page on Stripe's own checkout host is an acceptable redirect. */
export function validateCheckoutUrl(input: unknown): string {
  let url: URL;
  try {
    url = new URL(String(input));
  } catch {
    throw new StripeCheckoutError("The payment page address was invalid.");
  }
  if (
    typeof input !== "string" ||
    url.protocol !== "https:" ||
    url.hostname !== CHECKOUT_HOST ||
    url.port ||
    url.username ||
    url.password
  )
    throw new StripeCheckoutError("The payment page address was invalid.");
  return input;
}

/**
 * Verifies a Stripe-Signature header ("t=<unix>,v1=<hex>[,v1=<hex>]") against
 * the raw request body: HMAC-SHA256 of "<t>.<body>" with the endpoint secret,
 * compared in constant time, and rejected when older than five minutes.
 */
export function verifyWebhookSignature(
  payload: string,
  header: string | null,
  secret: string,
  nowMs: number = Date.now(),
  toleranceSeconds = 300,
): void {
  if (!secret) throw new WebhookSignatureError("No webhook secret configured.");
  if (!header) throw new WebhookSignatureError("Missing signature header.");
  let timestamp = "";
  const candidates: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.trim().split("=", 2);
    if (key === "t") timestamp = value ?? "";
    else if (key === "v1" && value) candidates.push(value);
  }
  if (!/^\d{1,12}$/.test(timestamp) || !candidates.length)
    throw new WebhookSignatureError("Malformed signature header.");
  if (Math.abs(nowMs / 1000 - Number(timestamp)) > toleranceSeconds)
    throw new WebhookSignatureError("Signature timestamp outside tolerance.");
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest();
  const matched = candidates.some((candidate) => {
    if (!/^[0-9a-f]{64}$/i.test(candidate)) return false;
    return timingSafeEqual(Buffer.from(candidate, "hex"), expected);
  });
  if (!matched) throw new WebhookSignatureError("Signature mismatch.");
}

/** Test helper and reference: produces the header Stripe would send. */
export function signWebhookPayload(
  payload: string,
  secret: string,
  timestampSeconds: number,
): string {
  const signature = createHmac("sha256", secret)
    .update(`${timestampSeconds}.${payload}`, "utf8")
    .digest("hex");
  return `t=${timestampSeconds},v1=${signature}`;
}
