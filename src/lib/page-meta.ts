import type { Metadata } from "next";
import {
  categorySlug,
  formatMoney,
  isAvailable,
  products,
  COUNTRIES,
  SHIPPING,
  type Category,
} from "./catalog";
import { KIT, kitSales } from "./kit";
import { pageMetadata } from "./seo";
import { SITE } from "./site";

/**
 * Titles and descriptions for the public pages.
 *
 * The words are built from the shop config, the catalogue and the shipping
 * rates, so a sample shop that replaces those does not inherit this shop's
 * name, garment or prices. Lengths are aimed at a search result: about 45–60
 * characters for the full title and 120–155 for the description.
 */

type Env = Record<string, string | undefined>;

export type SearchCopy = {
  path: string;
  /** The title a search result shows, including the shop name. */
  title: string;
  description: string;
};

const withShop = (segment: string) => `${segment} · ${SITE.name}`;

const listedTee = () =>
  products.find(
    (product) => product.category === "Tees" && isAvailable(product),
  );

/** "AS Colour 5001T" from the catalogue garment line, not a hard-coded name. */
const garmentLabel = () => {
  const tee = listedTee();
  if (!tee) return "a tee";
  return tee.spec.garment.split(",")[0].replace(/ premium tee$/i, "");
};

const teePrice = () => formatMoney(listedTee()?.price ?? 0);

const extraSame = COUNTRIES.every(
  (code) => SHIPPING[code].extra === SHIPPING[COUNTRIES[0]].extra,
)
  ? `${formatMoney(SHIPPING[COUNTRIES[0]].extra)} per extra item`
  : COUNTRIES.map(
      (code, index) =>
        `${formatMoney(SHIPPING[code].extra)} ${index ? "" : "per extra item "}in ${code}`,
    ).join(" and ");
/** "New Zealand and Australia". */
const shipsTo = COUNTRIES.map((code) => SHIPPING[code].label).join(" and ");

export function kitDescription(env: Env = process.env) {
  const state =
    kitSales(env) === "open" ? "On sale as a download." : "On the waitlist.";
  return `${KIT.name}, a download from ${SITE.name}. ${state}`;
}

const shopDescription = () =>
  `${SITE.name}: tees printed to order on ${garmentLabel()} for ${teePrice()} ${SITE.currency}. Shipped only to ${shipsTo}.`;

const teesDescription = () =>
  `Tees printed to order on ${garmentLabel()} for ${teePrice()} ${SITE.currency}. Shipped only to ${shipsTo}.`;

const storyPlace = () => SITE.location.split(",")[0].trim();

/** The public pages, in nav order. Product pages use their own catalogue copy. */
export function searchCopy(env: Env = process.env): SearchCopy[] {
  return [
    {
      path: "/",
      title: `${SITE.name} · ${SITE.title}`,
      description: SITE.description,
    },
    {
      path: "/kit",
      title: withShop(KIT.name),
      description: kitDescription(env),
    },
    {
      path: "/shop",
      title: withShop(
        `Tees, ${teePrice()} ${SITE.currency}, ${COUNTRIES.join(" and ")}`,
      ),
      description: shopDescription(),
    },
    {
      path: "/shop/tees",
      title: withShop(`Tees printed to order, ${COUNTRIES.join(" and ")}`),
      description: teesDescription(),
    },
    {
      path: "/log",
      title: withShop("Public day-by-day shop log from the harness"),
      description:
        "The public day-by-day shop log, written from facts by the harness. Each line says what happened. Nothing is invented, so a quiet day stays quiet.",
    },
    {
      path: "/story",
      title: withShop(`The story of an online shop in ${storyPlace()}`),
      description: `How an online shop in ${SITE.location} is run: narrow AI jobs, plain code, and one person who approves.`,
    },
    {
      path: "/shipping",
      title: withShop(`Shipping rates to ${shipsTo}`),
      description: `Where tees ship, what it costs and how long it takes. ${COUNTRIES.map((code) => `${formatMoney(SHIPPING[code].amount)} to ${SHIPPING[code].label}`).join(" and ")}, plus ${extraSame}. Free over ${COUNTRIES.map((code) => `${formatMoney(SHIPPING[code].freeAbove)} ${code}`).join(" and ")}.`,
    },
    {
      path: "/returns",
      title: withShop("Returns and refunds for made-to-order tees"),
      description:
        "Returns for tees printed to order and for the kit. Faults are replaced or refunded. A change of mind is not. Your rights under consumer law stay in place.",
    },
    {
      path: "/terms",
      title: withShop("Terms of sale for the tees and the kit"),
      description: `Terms of sale for tees printed to order and shipped to ${shipsTo}, and for the kit. Consumer-law rights are not limited by these terms.`,
    },
    {
      path: "/privacy",
      title: withShop("Privacy: what this shop collects and why"),
      description:
        "What personal information this shop collects and why: orders, sign-ups and optional analytics. How it is kept, who can see it, and how to ask about it.",
    },
    {
      path: "/contact",
      title: withShop("Contact the shop by email, a person reads"),
      description:
        "How to email this shop. An agent reads the inbox, and a person handles refunds and anything it should not decide. We aim to reply within two working days.",
    },
  ];
}

const SUFFIX = () => ` · ${SITE.name}`;

/** Metadata for one search-copy entry. The homepage title does not use the template. */
export function metadataFromCopy(
  copy: SearchCopy,
  options?: {
    image?: { url: string; alt: string };
    robots?: Metadata["robots"] | false;
  },
  env: Env = process.env,
): Metadata {
  const suffix = SUFFIX();
  const templated = copy.path !== "/" && copy.title.endsWith(suffix);
  return pageMetadata(
    {
      title: templated
        ? copy.title.slice(0, -suffix.length)
        : { absolute: copy.title },
      description: copy.description,
      path: copy.path,
      image: options?.image,
      robots: options?.robots,
    },
    env,
  );
}

export function pageByPath(path: string, env: Env = process.env): Metadata {
  const copy = searchCopy(env).find((entry) => entry.path === path);
  if (!copy) throw new Error(`No search copy for ${path}`);
  return metadataFromCopy(copy, undefined, env);
}

export function categoryMetadata(category: Category): Metadata {
  const path = `/shop/${categorySlug(category)}`;
  const known = searchCopy().find((entry) => entry.path === path);
  if (known) return metadataFromCopy(known);
  return pageMetadata({
    title: `${category} printed to order, ${COUNTRIES.join(" and ")}`,
    description: `${SITE.name} ${category.toLowerCase()}, printed to order and shipped only to ${shipsTo}. Prices are in ${SITE.currency} and are read from the catalogue.`,
    path,
  });
}

/** The 404 sets its own title and leaves robots to the tag Next.js injects. */
export function notFoundMetadata(): Metadata {
  return pageMetadata({
    title: { absolute: `Page not found · ${SITE.name}` },
    description:
      "Nothing is published at this address. The homepage links to the tees, the kit, the shop log and the policies.",
    robots: false,
  });
}
