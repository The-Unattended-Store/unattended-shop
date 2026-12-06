import {
  addressMark,
  dashboardOn,
  joinMember,
  memberCookie,
  memberToken,
  readCodeTicket,
  sameCode,
} from "@/lib/dashboard";
import { assertSameOrigin, json, readJsonBody, RequestError } from "@/lib/http";
import { clientKey, codeTryLimiter, signupLimiter } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The emailed code lands here, typed into the page that asked for it, with
 * the sealed ticket that page was handed. The right code makes the address a
 * member and opens the dashboard on this browser, the same as the link does.
 *
 * A code is six digits, so guesses are counted per address: five in half an
 * hour, right or wrong. Past that the link in the email still works.
 */
export async function POST(request: Request): Promise<Response> {
  if (!dashboardOn()) return json({ error: "Not found." }, 404);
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
    const code =
      typeof fields.code === "string" ? fields.code.replace(/[\s-]/g, "") : "";
    if (!/^\d{6}$/.test(code))
      throw new RequestError("Enter the 6-digit code from the email.", 400);
    const ticket = readCodeTicket(
      typeof fields.ticket === "string" ? fields.ticket : null,
    );
    if (!ticket)
      throw new RequestError(
        "That code has run out. Enter your email for a new one.",
        400,
      );
    if (!codeTryLimiter.check(addressMark(ticket.email)).ok)
      throw new RequestError(
        "Too many tries. Open the link in the email instead, or try again in half an hour.",
        429,
      );
    if (!sameCode(code, ticket.code))
      throw new RequestError(
        "That code is not right. Check the newest email.",
        400,
      );
    // The code reached the address, so the address is not checked again.
    const result = await joinMember(ticket.email, {
      mailCheck: async () => true,
    });
    const token = result.state === "joined" ? memberToken() : null;
    if (!token) {
      if (result.state === "failed")
        console.error(`[member] ${JSON.stringify({ join: result.reason })}`);
      return json(
        { error: "Sign-up is not working just now. Try again in a minute." },
        502,
      );
    }
    return json({ ok: true }, 200, { "Set-Cookie": memberCookie(token) });
  } catch (error) {
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status, error.headers);
    return json({ error: "Sign-up is unavailable right now." }, 500);
  }
}
