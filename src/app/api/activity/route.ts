import {
  activityLog,
  addActivity,
  liveActivity,
  pageOpened,
  placeFrom,
  recentActivity,
  visitorEvent,
} from "@/lib/activity";
import { countTotal } from "@/lib/dashboard";
import { assertSameOrigin, json, readJsonBody, RequestError } from "@/lib/http";
import { activityLimiter, clientKey } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const quiet = () =>
  new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/**
 * The live window's events, newest first. The same answer for everyone, so
 * the host may keep it for a few seconds: however many people are watching,
 * the database is asked at most once in that time.
 */
export async function GET(): Promise<Response> {
  if (liveActivity() === "off") return json({ error: "Not found." }, 404);
  const feed = await recentActivity(30);
  if (!feed) return json({ events: [], viewsLastHour: 0 }, 200);
  return json(feed, 200, {
    "Cache-Control":
      "public, max-age=0, s-maxage=10, stale-while-revalidate=30",
  });
}

/**
 * A visitor's browser reports that a design's page was opened or that a
 * design went into a bag. The answer is the same whatever happened, and the
 * visitor's address is used only to hold back a flood: it is never stored.
 */
export async function POST(request: Request): Promise<Response> {
  const mode = liveActivity();
  if (mode === "off") return json({ error: "Not found." }, 404);
  try {
    assertSameOrigin(request);
    if (!activityLimiter.check(clientKey(request.headers)).ok) return quiet();
    const body = await readJsonBody(request, 512);
    const event = visitorEvent(body, request.headers, mode);
    if (event) {
      // The window shows it once; the day's total counts it every time.
      const [result] = await Promise.all([
        addActivity(event),
        countTotal(
          event.kind === "bag" ? "bag" : "view",
          event.subject,
          event.place.country,
        ),
      ]);
      if (result.state === "failed")
        console.error(activityLog(event.kind, result));
    } else if (pageOpened(body, request.headers)) {
      await countTotal("page", null, placeFrom(request.headers, mode).country);
    }
    return quiet();
  } catch (error) {
    if (error instanceof RequestError)
      return json({ error: error.message }, error.status, error.headers);
    return quiet();
  }
}
