import { activityLog, noteOrder } from "@/lib/activity";
import { deliverKit } from "@/lib/delivery";
import { copyOrder } from "@/lib/order-copy";
import { confirmOrder } from "@/lib/order-email";
import { handoffLog, handOffOrder, type HandoffResult } from "@/lib/handoff";
import { json, readTextBody, RequestError } from "@/lib/http";
import { verifyWebhookSignature, WebhookSignatureError } from "@/lib/stripe";
import { recordRefund, supabaseLog } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const BODY_LIMIT = 512 * 1024;

/**
 * Stripe calls this after a payment. The signature is checked against the raw
 * body before anything is parsed, so nobody else can post a fake order here.
 *
 * A paid order is logged, then handled by plain code with no agent: a kit
 * purchase is delivered (src/lib/delivery.ts) and a tee order is handed to the
 * printer as a draft (src/lib/handoff.ts). Stripe itself holds the order, the
 * address and the receipt. No customer details are logged.
 *
 * Last, the order is copied to the shop's own database (src/lib/supabase.ts)
 * if one is connected. That copy is allowed to fail.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) return json({ error: "Webhook is not configured." }, 503);
  try {
    const payload = await readTextBody(request, BODY_LIMIT);
    verifyWebhookSignature(
      payload,
      request.headers.get("stripe-signature"),
      secret,
    );
    let event: { id?: unknown; type?: unknown; data?: { object?: unknown } };
    try {
      event = JSON.parse(payload);
    } catch {
      throw new RequestError("Invalid event body.", 400);
    }
    if (event.type === "checkout.session.completed") {
      const session = (event.data?.object ?? {}) as Record<string, unknown>;
      const metadata = (session.metadata ?? {}) as Record<string, unknown>;
      const kind = metadata.kind === "digital" ? "digital" : "physical";
      console.log(
        `[order] ${JSON.stringify({
          event: event.id,
          session: session.id,
          kind,
          payment_status: session.payment_status,
          amount_total: session.amount_total,
          currency: session.currency,
          country: metadata.delivery_country,
          pack_list: metadata.pack_list,
          livemode: session.livemode,
        })}`,
      );
      // The database copy is written last and whatever happened above: in a
      // `finally`, so a hand-off that throws is still copied as paid, and it
      // can never change the answer Stripe gets.
      let handoff: HandoffResult | null = null;
      try {
        // Purchase delivery: plain code, no agent. A failure here answers 500
        // so that Stripe sends the event again; repeats are safe.
        if (kind === "digital" && session.payment_status === "paid")
          console.log(
            `[delivery] ${JSON.stringify({ session: session.id, result: await deliverKit(session) })}`,
          );
        // Order hand-off: the paid order goes to the supplier unconfirmed.
        // If the printer cannot be reached this throws, the answer is 500 and
        // Stripe sends the event again. One payment can never become two orders.
        if (kind === "physical" && session.payment_status === "paid") {
          handoff = await handOffOrder(String(session.id));
          const line = handoffLog(session.id, handoff);
          // A paid order that did not reach the printer needs a person to look.
          if (handoff.state === "held" || handoff.state === "not-configured")
            console.error(line);
          else console.log(line);
          // "We have your order", when the owner has switched it on. The
          // payment and the hand-off are already done, so a failure to send
          // is logged for a person and never undoes them.
          try {
            const emailed = await confirmOrder(session);
            if (emailed !== "off")
              console.log(
                `[order-email] ${JSON.stringify({ session: session.id, result: emailed })}`,
              );
          } catch (error) {
            console.error(
              `[order-email] ${JSON.stringify({ session: session.id, result: "failed", reason: error instanceof Error ? error.message : "unknown" })}`,
            );
          }
        }
      } finally {
        const copied = await copyOrder(session, handoff);
        if (copied.state !== "not-configured")
          console.log(supabaseLog("order", copied));
      }
      // The live window, once everything above has worked: a real payment
      // only, and nothing about the buyer. It never throws.
      const shown = await noteOrder(session);
      if (shown.state === "failed") console.error(activityLog("order", shown));
    }
    if (event.type === "charge.refunded") {
      const charge = (event.data?.object ?? {}) as Record<string, unknown>;
      const copied = await recordRefund(charge.payment_intent);
      if (copied.state !== "not-configured")
        console.log(supabaseLog("refund", copied));
    }
    // Acknowledge every verified event so Stripe does not retry ones we ignore.
    return json({ received: true });
  } catch (error) {
    if (error instanceof WebhookSignatureError)
      return json({ error: "Signature check failed." }, 400);
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status);
    return json({ error: "Webhook handling failed." }, 500);
  }
}
