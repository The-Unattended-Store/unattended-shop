/**
 * Which supplier fulfils this shop's orders: `fulfilment.provider` in
 * shop.config.json. The hand-off and the sweep ask here and nowhere else.
 */
import { SITE } from "../site";
import { PROVIDERS } from "./registry";
import type { Env, Supplier } from "./types";

export * from "./types";
export { PROVIDERS };
export type ProviderName = keyof typeof PROVIDERS;

export const isProvider = (name: unknown): name is ProviderName =>
  typeof name === "string" && Object.hasOwn(PROVIDERS, name);

/** The provider named in the config. An unknown name is a mistake, not a default. */
export function configuredProvider(): ProviderName {
  const name = SITE.fulfilment.provider;
  if (!isProvider(name))
    throw new Error(
      `shop.config.json: fulfilment.provider "${name}" is not one of ${Object.keys(PROVIDERS).join(", ")}`,
    );
  return name;
}

/** The shop's supplier, or null when it is not connected yet. */
export function getSupplier(
  env: Env,
  fetchImpl: typeof fetch,
  provider: ProviderName = configuredProvider(),
): Supplier | null {
  return PROVIDERS[provider](env, fetchImpl);
}
