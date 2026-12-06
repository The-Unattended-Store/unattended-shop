import {
  COUNTRIES,
  coreProducts,
  DELIVERY_DAYS,
  isAvailable,
  SHIPPING,
} from "./core-catalog";
import { takingRealOrders } from "./seo";
import { holdingMode, indexingAllowed, SITE, siteUrl } from "./site";

type Env = Record<string, string | undefined>;

/**
 * The product feed for Google Merchant Center, so the products can appear in
 * Google's free product listings (the Shopping tab and Search).
 *
 * Built from the same catalogue, prices and shipping rates the pages and the
 * structured data use, so the feed cannot say something the shop does not.
 * Only products that can be bought are listed, one entry per option, grouped
 * by product. What is said about each comes from its `listing`, which the
 * shop's own catalogue writes: this file knows nothing about what is sold. Until real payments are on (a live Stripe key with the live switch)
 * every entry says "out_of_stock": nothing can actually be bought, and Google
 * is not told otherwise.
 *
 * Served at /merchant-feed.xml only while ALLOW_INDEXING=true and the
 * holding page is off. Merchant Center also needs to crawl the product pages
 * the feed links to, which it cannot do while the site is blocked.
 */

const escape = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const money = (cents: number) => `${(cents / 100).toFixed(2)} ${SITE.currency}`;

export const merchantFeedOn = (env: Env = process.env) =>
  indexingAllowed(env) && !holdingMode(env);

/** One feed entry per design and size. */
export function merchantItems(env: Env = process.env) {
  const base = siteUrl(env);
  const availability = takingRealOrders(env) ? "in_stock" : "out_of_stock";
  return coreProducts.filter(isAvailable).flatMap((product) => {
    const listing = product.listing;
    if (!listing) return [];
    return product.sizes.map((size) => ({
      id: `${product.id}-${size}`.toLowerCase(),
      item_group_id: product.id,
      title: [listing.title, listing.titleDetail, size]
        .filter(Boolean)
        .join(", "),
      description: listing.description,
      link: `${base}/products/${listing.slug}`,
      image_link: `${base}${listing.image}`,
      availability,
      price: money(product.price),
      brand: SITE.name,
      condition: "new",
      identifier_exists: "no",
      size,
      ...listing.feed,
      min_handling_time: String(DELIVERY_DAYS.handling[0]),
      max_handling_time: String(DELIVERY_DAYS.handling[1]),
      shipping: COUNTRIES.map((country) => ({
        country,
        price: money(SHIPPING[country].amount),
      })),
    }));
  });
}

/** The feed as RSS 2.0 with Google's product namespace. */
export function merchantFeed(env: Env = process.env): string {
  const tag = (name: string, value: string) =>
    `      <g:${name}>${escape(value)}</g:${name}>`;
  const items = merchantItems(env).map((item) => {
    const { shipping, title, description, link, ...fields } = item;
    return [
      "    <item>",
      `      <title>${escape(title)}</title>`,
      `      <link>${escape(link)}</link>`,
      `      <description>${escape(description)}</description>`,
      ...Object.entries(fields).map(([name, value]) =>
        tag(name, String(value)),
      ),
      ...shipping.map(
        (rate) =>
          `      <g:shipping><g:country>${rate.country}</g:country><g:price>${escape(rate.price)}</g:price></g:shipping>`,
      ),
      "    </item>",
    ].join("\n");
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    "  <channel>",
    `    <title>${escape(SITE.name)}</title>`,
    `    <link>${escape(siteUrl(env))}</link>`,
    `    <description>${escape(SITE.description)}</description>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
