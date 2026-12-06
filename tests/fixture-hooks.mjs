import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Which of the shop's own data files the fixture shop has a copy of. */
const SWAPS = [
  [/\/shop\.config\.json$/, "shop.config.json"],
  [/\/src\/lib\/designs\.ts$/, "designs.ts"],
  [
    /\/harness\/packs\/print-on-demand\/printful-map\.json$/,
    "printful-map.json",
  ],
  [/\/content\/shop-log\.json$/, "shop-log.json"],
];

/**
 * The paid kit's fixture shop is the free core's with the paid parts switched
 * on: its own copy of a file, under fixtures/paid/, is read first when it is
 * there. The free core has no such folder.
 */
export const paidFirst = (name) =>
  existsSync(fileURLToPath(new URL(`./fixtures/paid/${name}`, import.meta.url)))
    ? `paid/${name}`
    : name;

/** The fixture file to load in place of this one, or null to load it as it is. */
export function swapFor(file) {
  const plain = file.split("?")[0];
  if (plain.includes("/tests/fixtures/")) return null;
  for (const [pattern, name] of SWAPS) if (pattern.test(plain)) return name;
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  const found = await nextResolve(specifier, context);
  const name = swapFor(found.url);
  return name
    ? {
        ...found,
        url: new URL(`./fixtures/${paidFirst(name)}`, import.meta.url).href,
      }
    : found;
}
