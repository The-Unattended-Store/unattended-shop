import assert from "node:assert/strict";
import { test } from "node:test";
import { isAvailable, products, SHIPPING } from "../src/lib/catalog";
import {
  merchantFeed,
  merchantFeedOn,
  merchantItems,
} from "../src/lib/merchant-feed";
import { gaMeasurementId } from "../src/lib/site";
import { googleAllowed } from "../src/lib/visit-choice";

const open = { ALLOW_INDEXING: "true" };

test("the feed is served only while search engines are let in", () => {
  assert.equal(merchantFeedOn({}), false);
  assert.equal(merchantFeedOn(open), true);
  assert.equal(merchantFeedOn({ ...open, HOLDING_PAGE: "true" }), false);
});

test("the feed lists every size of every design on sale, and nothing else", () => {
  const items = merchantItems(open);
  const onSale = products.filter(isAvailable);
  assert.equal(
    items.length,
    onSale.reduce((sum, product) => sum + product.sizes.length, 0),
  );
  for (const item of items) {
    const product = onSale.find((p) => p.id === item.item_group_id);
    assert.ok(product, `${item.id} must be a design on sale`);
    assert.equal(item.price, `${(product.price / 100).toFixed(2)} NZD`);
    assert.ok(product.sizes.includes(item.size));
    assert.equal(item.shipping.length, Object.keys(SHIPPING).length);
  }
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
});

test("nothing is in stock until real payments are on", () => {
  for (const item of merchantItems(open))
    assert.equal(item.availability, "out_of_stock");
  const test = { ...open, STRIPE_SECRET_KEY: "sk_test_x" };
  for (const item of merchantItems(test))
    assert.equal(item.availability, "out_of_stock");
});

test("the feed is well-formed RSS with Google's namespace and escaped text", () => {
  const xml = merchantFeed(open);
  assert.match(xml, /^<\?xml version="1.0"/);
  assert.match(xml, /xmlns:g="http:\/\/base.google.com\/ns\/1.0"/);
  assert.equal(xml.match(/<item>/g)?.length, merchantItems(open).length);
  assert.doesNotMatch(xml, /&(?!amp;|lt;|gt;|quot;|apos;)/);
});

test("only a plain GA4 id is accepted, and Google loads only after an explicit OK", () => {
  assert.equal(gaMeasurementId({}), null);
  assert.equal(
    gaMeasurementId({ GA_MEASUREMENT_ID: " g-abc123XYZ " }),
    "G-ABC123XYZ",
  );
  assert.equal(gaMeasurementId({ GA_MEASUREMENT_ID: "UA-1234-1" }), null);
  assert.equal(gaMeasurementId({ GA_MEASUREMENT_ID: 'G-1"><script>' }), null);
  assert.equal(googleAllowed("ok"), true);
  assert.equal(googleAllowed(null), false);
  assert.equal(googleAllowed("off"), false);
});
