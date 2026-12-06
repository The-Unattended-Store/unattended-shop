import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DELIVERY_DAYS,
  formatMoney,
  isAvailable,
  products,
  SHIPPING,
} from "../src/lib/catalog";
import { POLICY_FACTS } from "../src/lib/chat-facts";
import {
  AI_CRAWLERS,
  breadcrumbLd,
  kitLd,
  ldJson,
  llmsText,
  ownershipTags,
  pageMetadata,
  PRIVATE_PATHS,
  productLd,
  robotsRules,
  shopLd,
  takingRealOrders,
} from "../src/lib/seo";
import { notFoundMetadata } from "../src/lib/page-meta";
import { merchantItems } from "../src/lib/merchant-feed";
import { KIT } from "../src/lib/kit";
import { SITE, siteUrl } from "../src/lib/site";

const BASE = `https://${SITE.host}`;
const open = { ALLOW_INDEXING: "true" };
const groups = (env: Record<string, string>) => {
  const rules = robotsRules(env).rules;
  return Array.isArray(rules) ? rules : [rules];
};

test("the site's address is the one it is served at, on the shop's own domain", () => {
  assert.equal(siteUrl({}), BASE);
  const host: string = SITE.host;
  const domain: string = SITE.domain;
  assert.ok(
    host === domain || host.endsWith(`.${domain}`),
    "host must be the domain or a name under it",
  );
});

test("every crawler is turned away until indexing is switched on", () => {
  for (const env of [{}, { ALLOW_INDEXING: "1" }, { AI_CRAWLERS: "on" }]) {
    const robots = robotsRules(env);
    assert.deepEqual(robots.rules, { userAgent: "*", disallow: "/" });
    assert.equal(robots.sitemap, undefined);
  }
});

test("with indexing on, search and AI crawlers are let in, but not to private pages", () => {
  const robots = robotsRules(open);
  assert.equal(robots.sitemap, `${BASE}/sitemap.xml`);
  const [everyone, ai] = groups(open);
  assert.equal(everyone.userAgent, "*");
  assert.equal(everyone.allow, "/");
  assert.deepEqual(ai.userAgent, [...AI_CRAWLERS]);
  assert.equal(ai.allow, "/");
  // A named crawler reads only its own group, so both must hold the list.
  for (const group of [everyone, ai])
    assert.deepEqual(group.disallow, [...PRIVATE_PATHS]);
  for (const name of ["GPTBot", "ClaudeBot", "PerplexityBot"])
    assert.ok((AI_CRAWLERS as readonly string[]).includes(name), name);
  for (const path of ["/api/", "/checkout/", "/kit/download"])
    assert.ok((PRIVATE_PATHS as readonly string[]).includes(path), path);
});

test("AI_CRAWLERS=off turns the AI crawlers away and leaves search engines alone", () => {
  const [everyone, ai] = groups({ ...open, AI_CRAWLERS: "off" });
  assert.equal(everyone.allow, "/");
  assert.deepEqual(ai.userAgent, [...AI_CRAWLERS]);
  assert.equal(ai.disallow, "/");
  assert.equal(ai.allow, undefined);
});

test("llms.txt describes the shop from the catalogue, the rates and the policy lines", () => {
  const text = llmsText({});
  assert.ok(text.startsWith(`# ${SITE.name}\n\n> ${SITE.description}\n`));
  assert.ok(text.includes(SITE.email));
  for (const product of products) {
    assert.ok(text.includes(`${BASE}/products/${product.slug}`), product.slug);
    if (isAvailable(product))
      assert.ok(text.includes(formatMoney(product.price)), product.slug);
  }
  for (const page of ["shipping", "returns", "terms", "privacy", "contact"])
    assert.ok(text.includes(`(${BASE}/${page})`), page);
  for (const fact of POLICY_FACTS) assert.ok(text.includes(fact), fact);
  assert.ok(text.includes(formatMoney(SHIPPING.NZ.amount)));
  assert.ok(text.includes(formatMoney(SHIPPING.NZ.freeAbove)));
  // Nothing half-built, and no way in to a private page.
  assert.doesNotMatch(text, /undefined|null|NaN|\[object/);
  for (const path of PRIVATE_PATHS)
    assert.ok(!text.includes(`${BASE}${path}`), path);
  // A kit that cannot be bought is not given a price.
  assert.ok(text.includes("there is a waitlist"));
});

test("in holding mode llms.txt says the shop is not open and lists no products", () => {
  const text = llmsText({ HOLDING_PAGE: "true" });
  assert.ok(text.includes("not open yet"));
  assert.ok(!text.includes("/products/"));
  assert.ok(!text.includes("/shop"));
});

test("a product on sale tells search engines its price, shipping and returns rule; a coming-soon one has no offer", () => {
  const onSale = products.find(isAvailable);
  assert.ok(onSale);
  const data = productLd(onSale, {});
  const offer = data.offers;
  assert.ok(offer);
  assert.equal(data.url, `${BASE}/products/${onSale.slug}`);
  assert.ok(data.image.startsWith(`${BASE}/`));
  assert.equal(offer.price, (onSale.price / 100).toFixed(2));
  assert.equal(offer.priceCurrency, "NZD");
  // Nothing can be bought in demo or in test mode. The feed says the same.
  assert.equal(offer.availability, "https://schema.org/OutOfStock");
  const testKey = { STRIPE_SECRET_KEY: "sk_test_" + "a".repeat(24) };
  const liveKey = { STRIPE_SECRET_KEY: "sk_live_" + "a".repeat(24) };
  for (const env of [{}, testKey, liveKey]) {
    assert.equal(takingRealOrders(env), false);
    assert.equal(
      productLd(onSale, env).offers?.availability,
      "https://schema.org/OutOfStock",
    );
    assert.ok(
      merchantItems(env).every((item) => item.availability === "out_of_stock"),
    );
  }
  const live = { ...liveKey, STRIPE_ALLOW_LIVE: "true" };
  assert.equal(takingRealOrders(live), true);
  assert.equal(
    productLd(onSale, live).offers?.availability,
    "https://schema.org/InStock",
  );
  assert.ok(
    merchantItems(live).every((item) => item.availability === "in_stock"),
  );
  assert.deepEqual(
    offer.shippingDetails.map((entry) => [
      entry.shippingDestination.addressCountry,
      entry.shippingRate.value,
    ]),
    Object.entries(SHIPPING).map(([code, rule]) => [
      code,
      (rule.amount / 100).toFixed(2),
    ]),
  );
  const days = offer.shippingDetails[0].deliveryTime;
  assert.equal(days.handlingTime.minValue, DELIVERY_DAYS.handling[0]);
  assert.equal(days.transitTime.maxValue, DELIVERY_DAYS.transit[1]);
  // "Two to three weeks" on the pages is at most 21 days here.
  assert.ok(DELIVERY_DAYS.handling[1] + DELIVERY_DAYS.transit[1] <= 21);
  assert.equal(
    offer.hasMerchantReturnPolicy.merchantReturnLink,
    `${BASE}/returns`,
  );
  const coming = products.find((product) => !isAvailable(product));
  if (coming) assert.equal("offers" in productLd(coming, {}), false);
});

test("the shop, the trail and the kit are described without inventing a price", () => {
  const graph = shopLd({})["@graph"];
  assert.deepEqual(
    graph.map((node) => node["@type"]),
    ["OnlineStore", "WebSite"],
  );
  assert.equal(graph[0].url, BASE);
  const trail = breadcrumbLd(
    [
      { name: "Shop", path: "/shop" },
      { name: "Thing", path: "/products/thing" },
    ],
    {},
  );
  assert.deepEqual(
    trail.itemListElement.map((step) => [step.position, step.item]),
    [
      [1, `${BASE}/shop`],
      [2, `${BASE}/products/thing`],
    ],
  );
  // Waitlist, and open-but-not-live, are a page. A Product appears only when it can really be bought.
  for (const env of [{}, { KIT_SALES: "open" }]) {
    const page = kitLd("A kit.", env);
    assert.equal(page["@type"], "WebPage");
    assert.equal("offers" in page, false);
    assert.ok(!JSON.stringify(page).includes((KIT.price / 100).toFixed(2)));
  }
  const selling = kitLd("A kit.", {
    KIT_SALES: "open",
    STRIPE_SECRET_KEY: "sk_live_" + "a".repeat(24),
    STRIPE_ALLOW_LIVE: "true",
  });
  assert.equal(selling["@type"], "Product");
  if (selling["@type"] !== "Product") return;
  assert.equal(selling.offers.availability, "https://schema.org/InStock");
  assert.equal(selling.offers.price, (KIT.price / 100).toFixed(2));
});

test("each page publishes its own canonical, Open Graph and Twitter fields", () => {
  const meta = pageMetadata(
    {
      title: "Shipping rates",
      description: "Where the shop ships.",
      path: "/shipping",
    },
    {},
  );
  const field = (value: object | null | undefined, key: string) =>
    value && key in value ? (value as Record<string, unknown>)[key] : undefined;
  assert.equal(meta.alternates?.canonical, "/shipping");
  assert.equal(field(meta.openGraph, "title"), `Shipping rates · ${SITE.name}`);
  assert.equal(field(meta.openGraph, "description"), "Where the shop ships.");
  assert.equal(field(meta.openGraph, "url"), "/shipping");
  assert.equal(field(meta.openGraph, "type"), "website");
  assert.equal(field(meta.openGraph, "siteName"), SITE.name);
  assert.equal(field(meta.openGraph, "locale"), "en_NZ");
  assert.equal(field(meta.twitter, "card"), "summary_large_image");
  assert.equal(field(meta.twitter, "title"), `Shipping rates · ${SITE.name}`);
  assert.equal(field(meta.twitter, "description"), "Where the shop ships.");
  assert.match(JSON.stringify(meta.openGraph), /\/opengraph-image/);
  assert.match(JSON.stringify(meta.twitter), /\/twitter-image/);
  const pictured = pageMetadata(
    {
      title: "Tee",
      description: "A tee.",
      path: "/products/example",
      image: { url: "/pictures/tee.webp", alt: "A tee" },
    },
    {},
  );
  assert.match(JSON.stringify(pictured.openGraph), /\/pictures\/tee\.webp/);
  assert.match(JSON.stringify(pictured.twitter), /\/pictures\/tee\.webp/);
  assert.doesNotMatch(JSON.stringify(pictured.openGraph), /opengraph-image/);
  assert.deepEqual(meta.robots, { index: false, follow: false });
  const open = pageMetadata(
    {
      title: "Shipping rates",
      description: "Where the shop ships.",
      path: "/shipping",
    },
    { ALLOW_INDEXING: "true" },
  );
  assert.deepEqual(open.robots, { index: true, follow: true });
  const missing = notFoundMetadata();
  // null, not undefined: it has to clear the default the root layout sets.
  assert.equal(missing.robots, null);
  assert.equal(missing.alternates, undefined);
  assert.equal(field(missing.openGraph, "url"), undefined);
  assert.equal(field(missing.openGraph, "type"), "website");
  assert.equal(field(missing.openGraph, "siteName"), SITE.name);
});

test("structured data cannot close its own script tag", () => {
  assert.ok(!ldJson({ name: "</script><script>x" }).includes("</script>"));
});

test("ownership codes are passed through only when they look like codes", () => {
  assert.deepEqual(ownershipTags({}), {});
  assert.deepEqual(
    ownershipTags({ GOOGLE_SITE_VERIFICATION: '"><script>' }),
    {},
  );
  assert.deepEqual(
    ownershipTags({
      GOOGLE_SITE_VERIFICATION: " abcDEF123_-xyz ",
      BING_SITE_VERIFICATION: "0123456789ABCDEF",
    }),
    {
      google: "abcDEF123_-xyz",
      other: { "msvalidate.01": "0123456789ABCDEF" },
    },
  );
});
