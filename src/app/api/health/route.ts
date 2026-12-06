import { json } from "@/lib/http";
import { healthReport } from "@/lib/health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What mode the shop is in and which connections are set, as yes or no only.
 * No key, address or customer detail is ever included. The harness health
 * check reads this every hour.
 */
export function GET(): Response {
  return json(healthReport());
}
