import { timingSafeEqual } from "node:crypto";
import { activityLog, noteCheck } from "@/lib/activity";
import { countTotal } from "@/lib/dashboard";
import { json } from "@/lib/http";
import { runSweep } from "@/lib/sweep";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Compares two secrets without leaking where they differ. */
function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * The hourly sweep. A scheduler calls this with HARNESS_CRON_SECRET; the
 * shop's own keys never leave the server. It hands off any paid tee order the
 * printer does not have yet (as a draft) and reports what needs a person.
 * The reply holds counts and states only.
 */
export async function POST(request: Request): Promise<Response> {
  const secret = process.env.HARNESS_CRON_SECRET?.trim() ?? "";
  if (secret.length < 24)
    return json({ error: "The sweep is not configured." }, 503);
  const given =
    /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (!sameSecret(given, secret)) return json({ error: "Not allowed." }, 401);
  try {
    const report = await runSweep();
    // A heartbeat for the live window: that the check ran, never what it found.
    if (report.configured) {
      const [noted] = await Promise.all([
        noteCheck(),
        countTotal("check", null, null),
      ]);
      if (noted.state === "failed") console.error(activityLog("check", noted));
    }
    return json(report);
  } catch {
    return json({ ok: false, error: "The sweep could not finish." }, 502);
  }
}
