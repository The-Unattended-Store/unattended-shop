import {
  dashboardOn,
  joinMember,
  memberCookie,
  memberToken,
  readLinkToken,
} from "@/lib/dashboard";
import { json } from "@/lib/http";
import { clientKey, signupLimiter } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const to = (request: Request, path: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: new URL(path, request.url).toString(),
      "Cache-Control": "no-store",
      // The link is a key: it is not passed on to the page it leads to.
      "Referrer-Policy": "no-referrer",
      ...(cookie ? { "Set-Cookie": cookie } : {}),
    },
  });

/**
 * The emailed link lands here. A link this shop made, still in time, makes
 * the address a member and opens the dashboard on this browser. Anything
 * else goes back to the sign-up with a plain reason.
 */
export async function GET(request: Request): Promise<Response> {
  if (!dashboardOn()) return json({ error: "Not found." }, 404);
  if (!signupLimiter.check(clientKey(request.headers)).ok)
    return to(request, "/dashboard?link=wait");
  const email = readLinkToken(new URL(request.url).searchParams.get("t"));
  if (!email) return to(request, "/dashboard?link=expired");
  // The address was checked before the link was sent, so not again here.
  const result = await joinMember(email, { mailCheck: async () => true });
  const token = result.state === "joined" ? memberToken() : null;
  if (!token) {
    if (result.state === "failed")
      console.error(`[member] ${JSON.stringify({ join: result.reason })}`);
    return to(request, "/dashboard?link=wait");
  }
  return to(request, "/dashboard", memberCookie(token));
}
