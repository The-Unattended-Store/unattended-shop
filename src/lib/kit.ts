/**
 * The kit: the harness that runs this shop, sold as a download.
 *
 * It is a digital product, so it has no sizes, no shipping and no delivery
 * address, and it is bought on its own, never through the bag.
 */
import SHOP from "../../shop.config.json";
import { setting } from "./setting";

type Env = Record<string, string | undefined>;

/** The digital product's details, from shop.config.json. */
export const KIT = SHOP.digital;

export type KitSales = "waitlist" | "open";

/**
 * The download can be bought only when DIGITAL_SALES (KIT_SALES, as it was) is exactly "open". Anything else
 * shows the waitlist, and the server refuses a kit checkout whatever the
 * browser sends.
 */
export const kitSales = (env: Env = process.env): KitSales =>
  setting(env, "DIGITAL_SALES") === "open" ? "open" : "waitlist";

/**
 * The file a demo checkout downloads: a tiny zip holding one README that says
 * it is a placeholder. Kept in the code so the demo works with nothing else
 * set up. It is not the product.
 */
export const DEMO_KIT_FILE = {
  name: `${KIT.id}-demo.zip`,
  base64:
    "UEsDBBQAAAAAAAAAcV3bifuKvwAAAL8AAAAKAAAAUkVBRE1FLnR4dERlbW8gZG93bmxvYWQKClRoaXMgaXMgYSBwbGFjZWhvbGRlciBmaWxlIGZyb20gYSBkZW1vIGNoZWNrb3V0LgpObyBwYXltZW50IHdhcyB0YWtlbiBhbmQgdGhpcyBpcyBub3QgdGhlIHByb2R1Y3QuCgpUaGUgcmVhbCBmaWxlIGlzIGRlbGl2ZXJlZCB0aGUgc2FtZSB3YXk6IHBheSwgZ2V0IGEgbGljZW5jZSBsaW5rLCBkb3dubG9hZC4KUEsBAh4DFAAAAAAAAABxXduJ+4q/AAAAvwAAAAoAAAAAAAAAAAAAAKSBAAAAAFJFQURNRS50eHRQSwUGAAAAAAEAAQA4AAAA5wAAAAAA",
} as const;

export type KitFileConfig = { url: string; token: string | null };

/**
 * Where the real kit file is kept: a private address the server fetches and
 * passes on to a buyer. Null until a kit exists and storage is connected.
 */
export function getKitFileConfig(env: Env = process.env): KitFileConfig | null {
  const url = setting(env, "DIGITAL_FILE_URL")?.trim() ?? "";
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  return { url, token: setting(env, "DIGITAL_FILE_TOKEN")?.trim() || null };
}
