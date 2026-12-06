import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  coreProducts,
  formatMoney,
  isAvailable,
  LOCALE,
} from "../../src/lib/core-catalog";
import { SITE } from "../../src/lib/site";

/**
 * The storefront contract.
 *
 * The design of this shop is its owner's: any layout, any look. These tests
 * are what has to stay true whatever it looks like. They read the pages as
 * they were last built (`npm run build`), for the shop in this folder, and
 * know nothing about how those pages are laid out.
 *
 * They are the kit's, not the shop's: an agent rebuilding the storefront
 * makes the pages pass them, and never edits them.
 */
const BUILT = ".next/server/app";
const built = existsSync(path.join(BUILT, "index.html"));
const skip = built
  ? false
  : "no build to read yet: run `npm run build`, then `npm test` again";

const page = (file: string) => readFileSync(path.join(BUILT, file), "utf8");
/** What a visitor reads: the page without its scripts and tags. */
const words = (html: string) =>
  html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");
const everyPage = (dir = BUILT): string[] =>
  readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return everyPage(full);
    return name.endsWith(".html") && !name.startsWith("_") ? [full] : [];
  });
const POLICIES = ["/shipping", "/returns", "/privacy", "/terms"];

test(
  "every product on sale has a page that shows its name and the server's price",
  { skip },
  () => {
    const onSale = coreProducts.filter(isAvailable);
    assert.ok(onSale.length > 0, "nothing is on sale");
    for (const product of onSale) {
      const slug = product.listing?.slug;
      assert.ok(
        slug,
        `${product.id} has no listing, so no page can be found for it`,
      );
      const file = `products/${slug}.html`;
      assert.ok(existsSync(path.join(BUILT, file)), `${file} was not built`);
      const text = words(page(file));
      assert.ok(
        text.includes(product.name),
        `${file} does not show "${product.name}"`,
      );
      // The price a customer reads is the one the server will charge.
      assert.ok(
        text.includes(formatMoney(product.price)),
        `${file} does not show ${formatMoney(product.price)}`,
      );
    }
  },
);

test(
  "the home page and every product page link to the four policies, and each policy has a page",
  { skip },
  () => {
    for (const policy of POLICIES)
      assert.ok(
        existsSync(path.join(BUILT, `${policy.slice(1)}.html`)),
        `${policy} was not built`,
      );
    const pages = [
      "index.html",
      ...coreProducts
        .filter(isAvailable)
        .map((product) => `products/${product.listing?.slug}.html`),
    ];
    for (const file of pages)
      for (const policy of POLICIES)
        assert.ok(
          new RegExp(`href="${policy}"`).test(page(file)),
          `${file} has no link to ${policy}`,
        );
  },
);

test(
  "no page loads a script, a style, a frame or a font from anywhere but this shop",
  { skip },
  () => {
    for (const file of everyPage()) {
      const html = readFileSync(file, "utf8");
      const outside = [
        ...html.matchAll(
          /<(?:script|iframe|link)\b[^>]*?\b(?:src|href)="(https?:)?\/\/([^"/]+)[^"]*"[^>]*>/g,
        ),
      ].filter((match) => {
        // A link to another site is fine. Loading from one is not.
        const tag = match[0];
        const loads =
          /^<(script|iframe)/.test(tag) ||
          /rel="(stylesheet|preload|modulepreload|preconnect|dns-prefetch|icon)"/.test(
            tag,
          );
        return loads && match[2] !== SITE.host && match[2] !== SITE.domain;
      });
      assert.deepEqual(
        outside.map((match) => match[0].slice(0, 120)),
        [],
        file,
      );
      assert.doesNotMatch(html, /@import\s+url\(["']?https?:/, file);
    }
  },
);

test("every page has a title and says what language it is in", { skip }, () => {
  for (const file of everyPage()) {
    const html = readFileSync(file, "utf8");
    assert.match(html, /<title>[^<]{3,}<\/title>/, `${file} has no title`);
    assert.ok(
      html.includes(`lang="${LOCALE}"`),
      `${file} is not marked ${LOCALE}`,
    );
  }
});

test("the bag sends the order to this shop's own checkout, and nothing in the storefront sets a price", () => {
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory())
        return full.split(path.sep).includes("api") ? [] : sources(full);
      return /\.tsx?$/.test(name) ? [full] : [];
    });
  const files = [...sources("src/components"), ...sources("src/app")];
  const calls = files.filter((file) =>
    /fetch\(\s*["'`]\/api\/checkout["'`]/.test(readFileSync(file, "utf8")),
  );
  assert.ok(calls.length > 0, "nothing in the storefront calls /api/checkout");
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    // A storefront never posts to a payment service itself.
    assert.doesNotMatch(
      text,
      /api\.stripe\.com|checkout\.stripe\.com\/c\/pay/,
      file,
    );
    // And never sends a price or a total with the order: the server works those out.
    for (const body of text.matchAll(
      /JSON\.stringify\(\s*\{([\s\S]*?)\}\s*\)/g,
    ))
      assert.doesNotMatch(
        body[1],
        /\b(price|total|subtotal|amount|shipping)\b\s*[:,}]/,
        `${file} sends a price to the server`,
      );
  }
});
