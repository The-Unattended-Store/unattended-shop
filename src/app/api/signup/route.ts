import { assertSameOrigin, json, readJsonBody, RequestError } from "@/lib/http";
import { clientKey, signupLimiter } from "@/lib/ratelimit";
import {
  addContact,
  getResendConfig,
  normaliseEmail,
  ResendError,
} from "@/lib/resend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Adds the address to the launch list on Resend.
 *
 * With RESEND_API_KEY or RESEND_SEGMENT_ID missing it only writes the address
 * to the server log and answers `{ ok: true, stored: false }`, so the page
 * keeps working and can tell the visitor the truth.
 */
export async function POST(request: Request): Promise<Response> {
  try {
    assertSameOrigin(request);
    const limit = signupLimiter.check(clientKey(request.headers));
    if (!limit.ok)
      throw new RequestError("Too many tries. Wait a minute.", 429, {
        "Retry-After": String(limit.retryAfterSeconds),
      });
    const body = await readJsonBody(request, 2048);
    const fields =
      body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {};
    const email = normaliseEmail(fields.email);
    if (!email) throw new RequestError("Enter a valid email address.", 400);
    // Two lists, kept apart: the shop opening, and the kit being ready.
    const list = fields.list === "kit" ? "kit" : "shop";
    const config = getResendConfig(process.env, list);
    if (!config) {
      console.log(`[signup] ${JSON.stringify({ email, list })}`);
      return json({ ok: true, stored: false });
    }
    await addContact(email, config);
    // Same answer whether the address was new or already there, so the form
    // cannot be used to find out who is on the list.
    return json({ ok: true, stored: true });
  } catch (error) {
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status, error.headers);
    if (error instanceof ResendError) {
      console.error(`[signup] ${error.message}`);
      return json(
        {
          error:
            "We could not add you to the list just now. Nothing was saved. Try again in a minute.",
        },
        502,
      );
    }
    return json({ error: "Sign-up is unavailable right now." }, 500);
  }
}
