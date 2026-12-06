/**
 * A starting point for another supplier. Copy this file, name it after the
 * supplier, fill in each method, add it to PROVIDERS in ../registry.ts, and add
 * it to the list in tests/fulfilment-contract.test.ts. The provider is ready
 * when those tests pass with stand-in replies shaped like the supplier's own
 * documentation. It is not supported by the kit: it is yours.
 *
 * Rules a provider keeps, which the contract tests check where they can:
 *   - createDraft never confirms, pays for or submits an order for making.
 *     If the supplier has no unconfirmed state, it is not a fit.
 *   - createDraft refuses a second order with the same reference, by throwing
 *     SupplierRefusedError. One payment, one order.
 *   - match never guesses. A line with no exact product is `unmatched`.
 *   - A busy or unreachable supplier throws SupplierUnavailableError, so the
 *     caller tries again later. A plain "no" throws SupplierRefusedError.
 *   - Error text from the supplier is never passed on: it can quote an address.
 *   - The token comes from `env`, by a name of its own. Never from a file.
 */
import type { Env, Supplier } from "../types";

export function templateSupplier(
  env: Env,
  fetchImpl: typeof fetch,
): Supplier | null {
  const token = env.TEMPLATE_API_TOKEN?.trim();
  // Not connected: the hand-off answers "not-configured" and attempts nothing.
  if (!token) return null;
  void fetchImpl;
  const todo = (): never => {
    throw new Error("This provider is a template and is not written yet.");
  };
  return {
    name: "template",
    label: "the supplier",
    charges: true,
    noteKey: "template_order_id",
    needsPayment: false,
    match: (lines) => (lines.length ? { unmatched: lines[0] } : { items: [] }),
    estimate: todo,
    find: todo,
    createDraft: todo,
    get: todo,
    list: todo,
  };
}
