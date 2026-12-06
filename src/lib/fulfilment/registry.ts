/**
 * The suppliers this shop can use, by the name shop.config.json gives. To add
 * one, write it from providers/_template.ts and name it here. This file and
 * a provider of your own are yours; the interface in types.ts and the limits
 * in handoff.ts are the kit's and stay as they are. The kit's own suppliers
 * come from kit-suppliers.ts, which is the kit's too.
 */
import { KIT_PROVIDERS } from "./kit-suppliers";
import type { SupplierFactory } from "./types";

export const PROVIDERS = {
  ...KIT_PROVIDERS,
} satisfies Record<string, SupplierFactory>;
