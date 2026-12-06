import {
  addressMark,
  CODE_WINDOW_MS,
  codeTicket,
  dashboardOn,
  joinMember,
  linkToken,
  mail,
  memberCode,
  memberCookie,
  memberToken,
} from "@/lib/dashboard";
import {
  EmailError,
  getMemberLinkConfig,
  memberLinkEmail,
  sendEmail,
} from "@/lib/email";
import {
  assertSameOrigin,
  json,
  readJsonBody,
  requestOrigin,
  RequestError,
} from "@/lib/http";
import {
  clientKey,
  linkCeilingLimiter,
  linkPerAddressLimiter,
  signupLimiter,
} from "@/lib/ratelimit";
import { normaliseEmail } from "@/lib/resend";
import { SITE } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UNAVAILABLE = {
  error: "Sign-up is not working just now. Try again in a minute.",
};

/**
 * Signs a visitor up for the dashboard.
 *
 * When the shop can send email, the visitor is sent a link and a six-digit
 * code, and becomes a member only by opening the one or typing the other:
 * that is how an address is shown to be real. The code is for someone who
 * reads their email on a different device; the page is handed a sealed ticket
 * to send back with it (see /api/member/code). Without email (or with
 * MEMBER_CONFIRM=off) the address opens the dashboard at once.
 *
 * The answer is the same for a new address and a known one, so the form
 * cannot be used to find out who is a member.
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
    // A field no person can see. Only a script fills it in, and a script is
    // told it worked and given nothing.
    if (typeof fields.website === "string" && fields.website.trim())
      return json({ ok: true, sent: true });
    const email = normaliseEmail(fields.email);
    if (!email) throw new RequestError("Enter a valid email address.", 400);

    const sending = getMemberLinkConfig();
    if (sending) {
      if (!(await mail.check(email.slice(email.lastIndexOf("@") + 1))))
        throw new RequestError(
          "That address does not look like it can receive email.",
          400,
        );
      const mark = addressMark(email);
      const now = Date.now();
      const token = linkToken(email, process.env, now);
      const code = memberCode(email, process.env, now);
      const ticket = codeTicket(email, process.env, now);
      if (!token || !code || !ticket) return json(UNAVAILABLE, 502);
      const sent = { ok: true, sent: true, ticket };
      // Past the limits the answer is still "sent": the form must not be a
      // way to fill someone's inbox, or to learn that it tried.
      if (
        !linkPerAddressLimiter.check(mark).ok ||
        !linkCeilingLimiter.check("all").ok
      )
        return json(sent);
      const link = `${requestOrigin(request)}/api/member/confirm?t=${token}`;
      try {
        await sendEmail(
          memberLinkEmail(email, SITE.name, link, code),
          // One email for a double press; a new one a few minutes later.
          `member-link-${mark}-${Math.floor(now / CODE_WINDOW_MS)}`,
          sending,
        );
      } catch (error) {
        // A second press inside the window: the email service has this one
        // already and will not take another. The first is on its way, and
        // the ticket above carries the same code.
        if (!(error instanceof EmailError && error.status === 409)) throw error;
      }
      return json(sent);
    }

    const result = await joinMember(email);
    if (result.state === "refused") throw new RequestError(result.reason, 400);
    const token = result.state === "joined" ? memberToken() : null;
    if (!token) {
      if (result.state === "failed")
        console.error(`[member] ${JSON.stringify({ join: result.reason })}`);
      return json(UNAVAILABLE, 502);
    }
    return json({ ok: true }, 200, { "Set-Cookie": memberCookie(token) });
  } catch (error) {
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status, error.headers);
    if (error instanceof EmailError) {
      console.error(`[member] ${JSON.stringify({ link: error.message })}`);
      return json(UNAVAILABLE, 502);
    }
    return json({ error: "Sign-up is unavailable right now." }, 500);
  }
}
