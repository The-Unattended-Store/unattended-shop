import { randomUUID } from "node:crypto";
import {
  calculateTotals,
  CartValidationError,
  validateCart,
  validateCountry,
} from "@/lib/commerce";
import {
  assertSameOrigin,
  json,
  readJsonBody,
  RequestError,
  requestOrigin,
} from "@/lib/http";
import { KIT, kitSales } from "@/lib/kit";
import { licenceReady, mintLicence } from "@/lib/licence";
import { checkoutLimiter, clientKey } from "@/lib/ratelimit";
import { holdingMode } from "@/lib/site";
import { settingName } from "@/lib/setting";
import {
  commerceMode,
  CommerceConfigurationError,
  createCheckoutSession,
  createKitCheckoutSession,
  getStripeConfig,
  StripeCheckoutError,
} from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BODY_LIMIT = 16 * 1024;

/**
 * The kit is bought on its own, straight from its page: one item, no bag, no
 * shipping. It is refused unless KIT_SALES=open, whatever the browser sends.
 * In demo mode the buyer is given a demo licence link that downloads only a
 * placeholder file.
 */
async function kitCheckout(request: Request): Promise<Response> {
  if (kitSales() !== "open")
    throw new CartValidationError(
      "The kit is not on sale yet. Join the waitlist and we will tell you when it is.",
    );
  if (commerceMode() === "demo") {
    const reference = `DEMO-${randomUUID().slice(0, 8).toUpperCase()}`;
    const key = mintLicence({ session: reference, sku: KIT.id, demo: true });
    return json({
      mode: "demo",
      reference,
      next: `/kit/thanks?key=${encodeURIComponent(key)}`,
      message:
        "Demo checkout complete. No payment was taken. The download is a placeholder file, not the kit.",
    });
  }
  // Never take money for something that cannot then be delivered.
  if (!licenceReady())
    throw new CommerceConfigurationError(
      `${settingName("DIGITAL_LICENCE_SECRET")} is not set.`,
    );
  const checkoutUrl = await createKitCheckoutSession(
    requestOrigin(request),
    getStripeConfig(),
  );
  return json({ mode: "stripe", checkoutUrl });
}

export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    if (holdingMode()) throw new RequestError("The shop is not open yet.", 503);
    const limit = checkoutLimiter.check(clientKey(request.headers));
    if (!limit.ok)
      throw new RequestError(
        "Too many checkout attempts. Wait a minute and try again.",
        429,
        { "Retry-After": String(limit.retryAfterSeconds) },
      );
    const body = await readJsonBody(request, BODY_LIMIT);
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new RequestError("Your bag request is invalid.", 400);
    const input = body as Record<string, unknown>;
    if (input.kit === true) return await kitCheckout(request);
    const lines = validateCart(input.lines);
    if (!lines.length)
      throw new CartValidationError(
        "Add something to your bag before checkout.",
      );
    const country = validateCountry(input.country);
    if (commerceMode() === "demo") {
      return json({
        mode: "demo",
        totals: calculateTotals(lines, country),
        reference: `DEMO-${randomUUID().slice(0, 8).toUpperCase()}`,
        message:
          "Demo checkout complete. No order was placed, no payment was taken, and no stock was reserved.",
      });
    }
    const checkoutUrl = await createCheckoutSession(
      lines,
      country,
      requestOrigin(request),
      getStripeConfig(),
    );
    return json({ mode: "stripe", checkoutUrl });
  } catch (error) {
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status, error.headers);
    if (error instanceof CartValidationError)
      return json({ error: error.message }, 400);
    if (error instanceof CommerceConfigurationError) {
      console.error(`[checkout] configuration: ${error.message}`);
      return json(
        {
          error:
            "Checkout is not ready yet. Your bag has been kept. Please try again later.",
        },
        503,
      );
    }
    if (error instanceof StripeCheckoutError) {
      console.error(`[checkout] stripe: ${error.message}`);
      return json(
        {
          error:
            "We could not start the payment page. Your bag has been kept. Please try again.",
        },
        502,
      );
    }
    return json(
      { error: "Checkout is temporarily unavailable. Your bag has been kept." },
      500,
    );
  }
}
