import type { Metadata, MetadataRoute } from "next";
import {
  CATEGORIES,
  categorySlug,
  CURRENCY,
  DELIVERY_DAYS,
  formatMoney,
  isAvailable,
  LOCALE,
  SHIPPING,
  shippingRate,
} from "./catalog";
import { coreProducts, type CoreProduct } from "./core-catalog";
import { POLICY_FACTS } from "./chat-facts";
import { KIT, kitSales } from "./kit";
import { holdingMode, indexingAllowed, SITE, siteUrl } from "./site";
import { commerceMode, getStripeConfig } from "./stripe";

type Env = Record<string, string | undefined>;

/**
 * How the shop presents itself to search engines and to AI assistants.
 *
 * Everything here is built from the same catalogue, rates and policy lines
 * the pages use, so what a crawler reads cannot drift from what a customer
 * reads. One switch governs all of it: until ALLOW_INDEXING=true, crawlers
 * are turned away and none of this is served.
 */

/** Addresses no crawler has a reason to read: endpoints, and pages meant for one buyer. */
export const PRIVATE_PATHS = [
  "/api/",
  "/checkout/",
  "/kit/download",
  "/kit/thanks",
] as const;

/**
 * The crawlers AI companies name in their own documentation: the ones that
 * gather pages for training, and the ones that fetch a page to answer a
 * person's question. Listed by name so the owner's choice about them is
 * stated, not implied.
 */
export const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
] as const;

/** AI crawlers are welcome unless AI_CRAWLERS is exactly "off". Search engines are not affected. */
export const aiCrawlersAllowed = (env: Env = process.env) =>
  env.AI_CRAWLERS !== "off";

export function robotsRules(env: Env = process.env): MetadataRoute.Robots {
  if (!indexingAllowed(env))
    return { rules: { userAgent: "*", disallow: "/" } };
  const base = siteUrl(env);
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: [...PRIVATE_PATHS] },
      // A crawler obeys only the group that names it, so the private paths
      // are repeated here.
      aiCrawlersAllowed(env)
        ? {
            userAgent: [...AI_CRAWLERS],
            allow: "/",
            disallow: [...PRIVATE_PATHS],
          }
        : { userAgent: [...AI_CRAWLERS], disallow: "/" },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}

const money = (cents: number) => (cents / 100).toFixed(2);

/**
 * True only when a real payment can be taken: a live Stripe key with the
 * live switch on. In demo and in test mode nothing can really be bought, and
 * search engines are not told otherwise.
 */
export function takingRealOrders(env: Env = process.env): boolean {
  if (commerceMode(env) !== "stripe") return false;
  try {
    return getStripeConfig(env).live;
  } catch {
    return false;
  }
}

/** The shop itself: who it is, where it sells, and its returns rule. */
export function shopLd(env: Env = process.env) {
  const base = siteUrl(env);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "OnlineStore",
        "@id": `${base}/#shop`,
        name: SITE.name,
        url: base,
        logo: `${base}/icon.svg`,
        email: SITE.email,
        description: SITE.description,
        areaServed: Object.keys(SHIPPING),
        hasMerchantReturnPolicy: returnPolicyLd(env),
      },
      {
        "@type": "WebSite",
        "@id": `${base}/#site`,
        name: SITE.name,
        url: base,
        description: SITE.description,
        inLanguage: LOCALE,
        publisher: { "@id": `${base}/#shop` },
      },
    ],
  };
}

/**
 * The returns rule as the returns page states it: made to order, so no
 * return for a change of mind. Faults are put right under consumer law,
 * which this does not limit; the link goes to the page that says so.
 */
function returnPolicyLd(env: Env) {
  return {
    "@type": "MerchantReturnPolicy",
    applicableCountry: Object.keys(SHIPPING),
    returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
    merchantReturnLink: `${siteUrl(env)}/returns`,
  };
}

/** What it costs to post one item to each country, and roughly how long it takes. */
function shippingLd() {
  return (Object.keys(SHIPPING) as (keyof typeof SHIPPING)[]).map((code) => ({
    "@type": "OfferShippingDetails",
    shippingRate: {
      "@type": "MonetaryAmount",
      value: money(SHIPPING[code].amount),
      currency: CURRENCY,
    },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: code },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: {
        "@type": "QuantitativeValue",
        minValue: DELIVERY_DAYS.handling[0],
        maxValue: DELIVERY_DAYS.handling[1],
        unitCode: "DAY",
      },
      transitTime: {
        "@type": "QuantitativeValue",
        minValue: DELIVERY_DAYS.transit[0],
        maxValue: DELIVERY_DAYS.transit[1],
        unitCode: "DAY",
      },
    },
  }));
}

/** One product. A coming-soon design has no offer: it cannot be bought and has no confirmed price. */
export function productLd(product: CoreProduct, env: Env = process.env) {
  const base = siteUrl(env);
  // What is said about it is the shop's own: its listing.
  const listing = product.listing;
  const url = `${base}/products/${listing?.slug ?? product.id}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: listing?.title ?? product.name,
    description: listing?.description ?? "",
    sku: product.id,
    ...listing?.data,
    size: [...product.sizes],
    brand: { "@type": "Brand", name: SITE.name },
    image: `${base}${listing?.image ?? ""}`,
    url,
    ...(isAvailable(product) && {
      offers: {
        "@type": "Offer",
        url,
        price: money(product.price),
        priceCurrency: CURRENCY,
        itemCondition: "https://schema.org/NewCondition",
        // The same rule as the merchant feed: nothing is in stock until a
        // live payment can actually be taken.
        availability: takingRealOrders(env)
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
        eligibleRegion: Object.keys(SHIPPING),
        seller: { "@type": "Organization", name: SITE.name },
        shippingDetails: shippingLd(),
        hasMerchantReturnPolicy: returnPolicyLd(env),
      },
    }),
  };
}

/** The trail to a page, for the line of links search results show above a title. */
export function breadcrumbLd(
  trail: readonly { name: string; path: string }[],
  env: Env = process.env,
) {
  const base = siteUrl(env);
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: step.name,
      item: `${base}${step.path}`,
    })),
  };
}

/**
 * The kit page. A Product with no offer fails Google's product check, and the
 * price in config is provisional, so a Product and Offer are emitted only
 * when the kit is on sale and a live payment can be taken. Until then the
 * page is a WebPage and the price is left out.
 */
export function kitLd(description: string, env: Env = process.env) {
  const base = siteUrl(env);
  const url = `${base}/kit`;
  const onSale = kitSales(env) === "open" && takingRealOrders(env);
  if (!onSale) {
    return {
      "@context": "https://schema.org",
      "@type": "WebPage" as const,
      name: KIT.name,
      description,
      url,
      isPartOf: { "@type": "WebSite", name: SITE.name, url: base },
      about: { "@type": "Thing", name: KIT.name, description },
    };
  }
  return {
    "@context": "https://schema.org",
    "@type": "Product" as const,
    name: KIT.name,
    description,
    sku: KIT.id,
    category: "Software",
    brand: { "@type": "Brand", name: SITE.name },
    url,
    offers: {
      "@type": "Offer",
      url,
      price: money(KIT.price),
      priceCurrency: CURRENCY,
      availability: "https://schema.org/InStock",
      seller: { "@type": "Organization", name: SITE.name },
    },
  };
}

const NOINDEX: Metadata["robots"] = { index: false, follow: false };

/**
 * Canonical, Open Graph and Twitter for one route.
 *
 * A child that sets `openGraph` or `twitter` replaces the whole object from
 * the layout, so every field the page should publish is set here. Omit
 * `path` on a page that should not be canonical (the 404). Pass `robots:
 * false` to clear the layout's default robots, which is how the 404 avoids a
 * second robots tag beside the one Next.js injects.
 */
export function pageMetadata(
  input: {
    title: string | { absolute: string };
    description: string;
    path?: string;
    image?: { url: string; alt: string };
    robots?: Metadata["robots"] | false;
  },
  env: Env = process.env,
): Metadata {
  const absolute =
    typeof input.title === "string"
      ? `${input.title} · ${SITE.name}`
      : input.title.absolute;
  // A nested openGraph replaces the layout's, which drops the file-based
  // share image on every route below the root. Point at those routes
  // explicitly. A product passes its own picture.
  const image = [
    input.image ?? {
      url: "/opengraph-image",
      alt: `${SITE.name} wordmark`,
    },
  ];
  const twitterImage = input.image?.url ?? "/twitter-image";
  // null clears the default the root layout sets, rather than inheriting it.
  const robots =
    input.robots === false
      ? null
      : (input.robots ??
        (indexingAllowed(env) ? { index: true, follow: true } : NOINDEX));
  return {
    title: input.title,
    description: input.description,
    ...(input.path ? { alternates: { canonical: input.path } } : {}),
    robots,
    openGraph: {
      type: "website",
      siteName: SITE.name,
      locale: "en_NZ",
      ...(input.path ? { url: input.path } : {}),
      title: absolute,
      description: input.description,
      images: image,
    },
    twitter: {
      card: "summary_large_image",
      title: absolute,
      description: input.description,
      images: [twitterImage],
    },
  };
}

/**
 * The codes Google Search Console and Bing Webmaster Tools give a site owner
 * to prove the site is theirs. They are public once set (they sit in every
 * page), so they are settings, not secrets. Anything that is not a plain
 * code is ignored.
 */
export function ownershipTags(env: Env = process.env) {
  const code = (value: string | undefined) =>
    value && /^[A-Za-z0-9_-]{10,120}$/.test(value.trim())
      ? value.trim()
      : undefined;
  const google = code(env.GOOGLE_SITE_VERIFICATION);
  const bing = code(env.BING_SITE_VERIFICATION);
  return {
    ...(google && { google }),
    ...(bing && { other: { "msvalidate.01": bing } }),
  };
}

/** A JSON-LD block as safe text for a script tag. */
export const ldJson = (data: unknown) =>
  JSON.stringify(data).replace(/</g, "\\u003c");

/**
 * /llms.txt: the shop in plain words for an AI assistant, in the layout
 * proposed at llmstxt.org (a title, a one-paragraph summary, then lists of
 * links). It says what is sold, what it costs, and the rules a customer
 * would ask about, so an assistant can answer from the shop's own statements.
 */
export function llmsText(env: Env = process.env): string {
  const base = siteUrl(env);
  const head = [
    `# ${SITE.name}`,
    "",
    `> ${SITE.description}`,
    "",
    `${SITE.name} is an online-only shop based in ${SITE.location}. Prices are in New Zealand dollars. Contact: ${SITE.email}.`,
  ];
  if (holdingMode(env))
    return [
      ...head,
      "",
      "The shop is not open yet.",
      "",
      "## Pages",
      "",
      `- [Privacy](${base}/privacy)`,
      `- [Contact](${base}/contact)`,
      "",
    ].join("\n");

  const onSale = coreProducts.filter(isAvailable);
  const coming = coreProducts.filter((product) => !isAvailable(product));
  const kitLine =
    kitSales(env) === "open"
      ? `${formatMoney(KIT.price)}, a download.`
      : "Not for sale yet; there is a waitlist.";
  const countries = (Object.keys(SHIPPING) as (keyof typeof SHIPPING)[]).map(
    (code) =>
      `- ${SHIPPING[code].label}: ${shippingRate(code)}; free on orders of ${formatMoney(SHIPPING[code].freeAbove)} or more.`,
  );
  return [
    ...head,
    "",
    "The shop is run day to day by AI agents working to written rules. A person approves every order before it is printed, every refund and every email reply.",
    "",
    "## Shop",
    "",
    `- [All designs](${base}/shop)`,
    ...CATEGORIES.map(
      (category) => `- [${category}](${base}/shop/${categorySlug(category)})`,
    ),
    ...onSale.map(
      (product) =>
        `- [${product.listing?.title ?? product.name}](${base}/products/${product.listing?.slug ?? product.id}): ${formatMoney(product.price)}. ${product.listing?.summary ? `${product.listing.summary}. ` : ""}${product.listing?.description ?? ""}`,
    ),
    ...coming.map(
      (product) =>
        `- [${product.listing?.title ?? product.name}](${base}/products/${product.listing?.slug ?? product.id}): coming soon, not yet for sale.`,
    ),
    "",
    "## The kit",
    "",
    `- [${KIT.name}](${base}/kit): the set of scheduled agent jobs that runs this shop, the store they run and the rules that keep them safe. ${kitLine}`,
    `- [Shop log](${base}/log): the public record of what the agents did each day.`,
    `- [The story](${base}/story): why the shop exists, what it holds to, and what is not finished yet.`,
    "",
    "## Shipping",
    "",
    ...countries,
    "",
    "## What a customer should know",
    "",
    ...POLICY_FACTS.map((fact) => `- ${fact}`),
    "",
    "## Policies",
    "",
    `- [Shipping](${base}/shipping): where we ship, what it costs and how long it takes.`,
    `- [Returns and refunds](${base}/returns): faults, change of mind, and the kit.`,
    `- [Terms of sale](${base}/terms)`,
    `- [Privacy](${base}/privacy)`,
    `- [Contact](${base}/contact): ${SITE.email}`,
    "",
  ].join("\n");
}
