/**
 * The catalogue rules the checkout depends on: what a product must have, what
 * is on sale, the shop's money, and where it ships. Core: the bag check, the
 * payment page and the order hand-off read these and nothing of the shop's
 * own pages. The products themselves come from designs.ts and the settings
 * from shop.config.json, which are the shop's.
 */
import { allDesigns, DEMO_RANGE } from "./designs";
import { SITE } from "./site";

/**
 * "available" designs can be bought. "coming-soon" designs
 * are shown with their own page but cannot be added to the bag, and the
 * server refuses them at checkout (see validateCart in commerce.ts).
 */
export type Availability = "available" | "coming-soon";

/**
 * What the bag check, the payment page and the order hand-off need from a
 * product, and all they read. Everything else on a product is the shop's own
 * and can be any shape.
 */
export type CoreProduct = {
  id: string;
  name: string;
  availability: Availability;
  /** Whole cents of the shop's currency. Zero means an unpriced concept, never purchasable. The server never trusts a price from the browser. */
  price: number;
  /** The options a buyer chooses between. One entry for a product with no choice. */
  sizes: readonly string[];
  /** One line about it for the payment page, in the shop's own words: "Black tee". */
  checkoutNote?: string;
  /**
   * How it is described to search engines, to a merchant feed and to an AI
   * assistant reading the site. The shop writes these; the code that builds
   * the feeds reads nothing else about a product, so it works for anything.
   * A product with no listing is left out of the feeds.
   */
  listing?: Listing;
};

export type Listing = {
  /** The last part of its page's address: "sample-one". */
  slug: string;
  /** Its name as a search result shows it: "Sample One tee". */
  title: string;
  description: string;
  /** The path of its main picture: "/products/sample-one.webp". */
  image: string;
  /** Goes between the title and the option in a product listing: "Black". */
  titleDetail?: string;
  /** A few words for a plain-text summary: "Black; sizes S, M, L". */
  summary?: string;
  /** More properties for the structured data on its page: colour, category. */
  data?: Record<string, string>;
  /** More fields for the merchant feed, by Google's own names: color, product_type. */
  feed?: Record<string, string>;
};

/** The designs on the site. Everything else in designs.ts is held back. */
export const coreProducts: readonly CoreProduct[] = DEMO_RANGE.map((id) => {
  const product = allDesigns.find((design) => design.id === id);
  if (!product) throw new Error(`DEMO_RANGE names an unknown design: ${id}`);
  return product;
});
export const products = coreProducts;

export const getProduct = (id: string) => coreProducts.find((p) => p.id === id);
/** Unpriced concepts cannot become purchasable through an availability-only edit. */
export const isAvailable = (p: Pick<CoreProduct, "availability" | "price">) =>
  p.availability === "available" && Number.isInteger(p.price) && p.price > 0;

/** The shop's currency, from shop.config.json: "NZD" as people write it. */
export const CURRENCY = SITE.currency.toUpperCase();
/** The same, as payment services write it: "nzd". */
export const CURRENCY_CODE = CURRENCY.toLowerCase();
/** How numbers, money and dates are written, and the page language. */
export const LOCALE = SITE.locale;

export const formatMoney = (cents: number) =>
  new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: CURRENCY,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);

export type CartLine = {
  productId: string;
  size: string;
  quantity: number;
};
export const lineKey = (line: Pick<CartLine, "productId" | "size">) =>
  `${line.productId}|${line.size}`;

/**
 * Shipping rates in whole cents, from shop.config.json: `amount` for the
 * first item and `extra` for each one after it, free at `freeAbove`.
 */
export type ShippingRule = {
  amount: number;
  extra: number;
  freeAbove: number;
  /** The country's name: "New Zealand". */
  label: string;
  /** A shorter name where a line is tight: "NZ". The label when left out. */
  short?: string;
};
export const SHIPPING: Record<string, ShippingRule> = SITE.shipping;
/** A country the shop ships to, by its two-letter code. */
export type Country = string;
export const COUNTRIES: Country[] = Object.keys(SHIPPING);
/** "NZ" where the shop gave a short name, "Australia" where it did not. */
export const shortCountry = (code: Country) =>
  SHIPPING[code].short ?? SHIPPING[code].label;
/** The country the bag starts on: the first one in the config. */
export const DEFAULT_COUNTRY: Country = COUNTRIES[0];
export const isCountry = (value: unknown): value is Country =>
  typeof value === "string" && (COUNTRIES as string[]).includes(value);

/**
 * Days from payment to delivery, as told to search engines, from
 * shop.config.json: `handling` is the check and the making, `transit` is the
 * post.
 */
export const DELIVERY_DAYS = SITE.deliveryDays;

/** "$14, plus $2.50 for each extra item", for the pages that state the rate. */
export const shippingRate = (code: Country) =>
  `${formatMoney(SHIPPING[code].amount)}, plus ${formatMoney(SHIPPING[code].extra)} for each extra item`;
