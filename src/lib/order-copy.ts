import { linesFrom, type HandoffResult } from "./handoff";
import { getStripeConfig } from "./stripe";
import {
  getSupabaseConfig,
  orderRow,
  recordOrder,
  type CopyDeps,
  type OrderStatus,
  type WriteResult,
} from "./supabase";

/**
 * Copies one paid order to the database after the payment webhook has done
 * its real work. Never throws: with no database it does nothing, and any
 * failure is returned as a result for the log.
 */
export async function copyOrder(
  session: Record<string, unknown>,
  handoff: HandoffResult | null,
  deps: CopyDeps = {},
): Promise<WriteResult> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  try {
    if (!getSupabaseConfig(env)) return { state: "not-configured" };
    const digital =
      (session.metadata as Record<string, unknown> | undefined)?.kind ===
      "digital";
    // A draft at the printer is "with the printer"; an order that could not be
    // handed off is "held" until a person has looked.
    const status: OrderStatus =
      handoff?.state === "drafted" || handoff?.state === "exists"
        ? "with_printer"
        : handoff?.state === "held" || handoff?.state === "not-configured"
          ? "held"
          : "paid";
    const lines = digital
      ? []
      : await linesFrom(String(session.id), getStripeConfig(env), fetchImpl);
    const row = orderRow(session, lines, { status });
    if (row && handoff && "order" in handoff)
      row.printful_order_id =
        typeof handoff.order === "number" ? handoff.order : null;
    return await recordOrder(row, { env, fetchImpl });
  } catch {
    return {
      state: "failed",
      reason: "the order could not be read for copying",
    };
  }
}
