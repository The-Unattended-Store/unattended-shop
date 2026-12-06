import {
  dashboardOn,
  dashboardTotals,
  isMember,
  memberTokenFrom,
} from "@/lib/dashboard";
import { asRange } from "@/lib/dashboard-text";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The dashboard's numbers, for members only. Never kept by a shared cache. */
export async function GET(request: Request): Promise<Response> {
  if (!dashboardOn()) return json({ error: "Not found." }, 404);
  if (!isMember(memberTokenFrom(request.headers.get("cookie"))))
    return json({ error: "Members only." }, 401);
  const days = asRange(new URL(request.url).searchParams.get("days"));
  const totals = await dashboardTotals(days);
  if (!totals)
    return json({ error: "The numbers are not available just now." }, 503);
  return json(totals);
}
