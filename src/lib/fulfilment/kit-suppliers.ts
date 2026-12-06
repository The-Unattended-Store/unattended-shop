/**
 * The suppliers this copy of the kit holds. The kit's file, not the shop's:
 * the free core and the paid kit each have their own, and an upgrade replaces
 * it. Your own supplier goes in registry.ts, which is yours.
 */
import type { OrderReader } from "../../../harness/lib/sources";
import { manualSupplier } from "./providers/manual";
import type { Env, Supplier, SupplierFactory } from "./types";

export const KIT_PROVIDERS = {
  manual: manualSupplier,
} satisfies Record<string, SupplierFactory>;

/** The product table a test may hand the order hand-off, and the supplier that reads one. */
export type VariantMap = never;
export const TABLE_PROVIDER: {
  name: string;
  build(env: Env, fetchImpl: typeof fetch, map: VariantMap): Supplier | null;
} | null = null;

/** How the harness lists the printer's orders with its own read-only token. */
export const ORDER_READER: OrderReader | null = null;
