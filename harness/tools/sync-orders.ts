import { linesFrom } from "../../src/lib/handoff";
import {
  orderRow,
  recordOrder,
  type OrderRow,
  type WriteResult,
} from "../../src/lib/supabase";
import {
  harnessStripeKey,
  printerOrders,
  stripeList,
  unavailable,
  type Source,
} from "../lib/sources";

/**
 * Rebuilds the database copy of customers and orders from Stripe and
 * Printful, which are the record. Run it after first connecting the
 * database, or whenever the copy is in doubt. Safe to run any number of
 * times: each order is written by its reference, and a full re-read is
 * allowed to correct a status.
 *
 * Plain code, run by the owner. No agent job may run it, and it prints
 * counts only.
 */
type Env = Record<string, string | undefined>;

export async function collectOrders(
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<{ rows: OrderRow[]; skipped: number }>> {
  const key = harnessStripeKey(env);
  const sessions = await stripeList(
    "/v1/checkout/sessions",
    "status=complete&expand%5B%5D=data.payment_intent.latest_charge",
    env,
    fetchImpl,
  );
  if (!sessions.available || !key)
    return unavailable("Stripe could not be read");
  const paid = sessions.value.filter(
    (session) => session.payment_status === "paid",
  );
  const isTees = (session: Record<string, unknown>) =>
    (session.metadata as Record<string, unknown> | undefined)?.kind !==
    "digital";
  // A rebuild may replace a later status, so it must not run half-informed.
  const printed = paid.some(isTees)
    ? await printerOrders(env, fetchImpl)
    : null;
  if (printed && !printed.available)
    return unavailable(`the printer could not be read: ${printed.reason}`);
  const stripe = { secretKey: key.key, live: key.key.includes("_live_") };
  const rows: OrderRow[] = [];
  let skipped = 0;
  for (const session of paid) {
    const tees = isTees(session);
    let lines: Awaited<ReturnType<typeof linesFrom>> = [];
    if (tees)
      try {
        lines = await linesFrom(String(session.id), stripe, fetchImpl);
      } catch {
        return unavailable("Stripe could not be read");
      }
    const row = orderRow(session, lines, {
      // A paid tee order the printer has never heard of needs a person.
      status: tees ? "held" : "paid",
    });
    if (!row) {
      skipped += 1;
      continue;
    }
    const printer = printed?.value.find(
      (order) => order.externalId === row.printful_external_id,
    );
    rows.push(printer ? (orderRow(session, lines, { printer }) ?? row) : row);
  }
  return { available: true, value: { rows, skipped } };
}

export type SyncReport = {
  orders: number;
  customers: number;
  skipped: number;
  written: number;
  failed: number;
  /** The first failure's reason, for the owner. Never a customer detail. */
  reason?: string;
};

export async function syncOrders(
  env: Env,
  options: { dryRun?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<Source<SyncReport>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const collected = await collectOrders(env, fetchImpl);
  if (!collected.available) return collected;
  const { rows, skipped } = collected.value;
  const report: SyncReport = {
    orders: rows.length,
    customers: new Set(rows.map((row) => row.customer_email)).size,
    skipped,
    written: 0,
    failed: 0,
  };
  if (options.dryRun) return { available: true, value: report };
  for (const row of rows) {
    const result: WriteResult = await recordOrder(row, {
      env,
      fetchImpl,
      force: true,
    });
    if (result.state === "not-configured")
      return unavailable(
        "the database is not connected: SUPABASE_URL and SUPABASE_SECRET_KEY",
      );
    if (result.state === "written") report.written += 1;
    else {
      report.failed += 1;
      report.reason ??= "reason" in result ? result.reason : undefined;
    }
  }
  return { available: true, value: report };
}
