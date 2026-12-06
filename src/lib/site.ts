import SHOP from "../../shop.config.json";

/** Brand constants (from shop.config.json) and the environment switches that change what the site shows. */
export const SITE = SHOP;

type Env = Record<string, string | undefined>;

/**
 * Light or dark, and the colour a phone's browser bar takes. From `theme` in
 * shop.config.json; a config written before that setting existed is read as
 * dark, as the kit first shipped.
 */
export const THEME: { colorScheme: "light" | "dark"; themeColor: string } =
  (() => {
    const theme = (
      SHOP as { theme?: { colorScheme?: string; themeColor?: string } }
    ).theme;
    return {
      colorScheme: theme?.colorScheme === "light" ? "light" : "dark",
      themeColor: /^#[0-9a-fA-F]{6}$/.test(theme?.themeColor ?? "")
        ? theme!.themeColor!
        : "#0b0f0c",
    };
  })();

/**
 * Canonical public origin: the address in shop.config.json that the site is
 * served at. Set NEXT_PUBLIC_SITE_URL per deployment if it differs.
 */
export const siteUrl = (env: Env = process.env) =>
  (env.NEXT_PUBLIC_SITE_URL || `https://${SITE.host}`).replace(/\/+$/, "");

/** Search engines stay blocked until ALLOW_INDEXING=true. One switch, off by default. */
export const indexingAllowed = (env: Env = process.env) =>
  env.ALLOW_INDEXING === "true";

/** HOLDING_PAGE=true replaces the shop with the sign, the story and an email sign-up. */
export const holdingMode = (env: Env = process.env) =>
  env.HOLDING_PAGE === "true";

/**
 * The Google Analytics 4 measurement id (G-...), from GA_MEASUREMENT_ID. Not
 * a secret: it sits in every page once set. Anything that is not a plain id
 * is ignored, and with none the site loads nothing from Google.
 */
export function gaMeasurementId(env: Env = process.env): string | null {
  const id = env.GA_MEASUREMENT_ID?.trim().toUpperCase();
  return id && /^G-[A-Z0-9]{4,20}$/.test(id) ? id : null;
}
