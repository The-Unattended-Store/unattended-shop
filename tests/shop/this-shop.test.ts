import test from "node:test";
import assert from "node:assert/strict";
import { loadHarness } from "../../harness/lib/job";
import { calculateTotals, validateCart } from "../../src/lib/commerce";
import {
  COUNTRIES,
  coreProducts,
  CURRENCY,
  formatMoney,
  isAvailable,
  LOCALE,
  SHIPPING,
} from "../../src/lib/core-catalog";
import { isProvider } from "../../src/lib/fulfilment";
import { SITE } from "../../src/lib/site";

/**
 * This shop, as it is in this folder: its own config and its own products,
 * put through the same rules the checkout uses. The tests in the folder
 * above guard the checkout itself, against a shop of their own. These are
 * the ones that say whether YOUR shop is sound, and they are yours to add to.
 */
test("the shop's money, language and timezone are real", () => {
  assert.match(CURRENCY, /^[A-Z]{3}$/);
  assert.doesNotThrow(
    () =>
      new Intl.NumberFormat(LOCALE, { style: "currency", currency: CURRENCY }),
  );
  assert.doesNotThrow(
    () => new Intl.DateTimeFormat("en", { timeZone: SITE.timezone }),
  );
  assert.ok(formatMoney(100).length > 0);
});

test("the shop ships somewhere, at whole-cent rates", () => {
  assert.ok(COUNTRIES.length > 0);
  for (const code of COUNTRIES) {
    assert.match(code, /^[A-Z]{2}$/, code);
    const rule = SHIPPING[code];
    assert.ok(rule.label.trim(), code);
    for (const amount of [rule.amount, rule.extra, rule.freeAbove])
      assert.ok(Number.isInteger(amount) && amount >= 0, `${code}: ${amount}`);
  }
});

test("every product has what the checkout needs", () => {
  const ids = new Set<string>();
  assert.ok(coreProducts.length > 0);
  for (const product of coreProducts) {
    assert.ok(product.id && !ids.has(product.id), `id ${product.id}`);
    ids.add(product.id);
    assert.ok(product.name.trim(), product.id);
    assert.ok(
      Number.isInteger(product.price) && product.price >= 0,
      product.id,
    );
    assert.ok(
      product.sizes.length > 0,
      `${product.id} has no option to choose`,
    );
    assert.equal(new Set(product.sizes).size, product.sizes.length, product.id);
  }
});

test("everything on sale can be put through the bag, to every country", () => {
  const onSale = coreProducts.filter(isAvailable);
  for (const product of onSale)
    for (const size of product.sizes) {
      const lines = validateCart([
        { productId: product.id, size, quantity: 1 },
      ]);
      for (const country of COUNTRIES) {
        const totals = calculateTotals(lines, country);
        assert.equal(totals.subtotal, product.price);
        assert.equal(totals.total, totals.subtotal + totals.shipping);
        assert.equal(totals.currency, CURRENCY);
        assert.ok(Number.isInteger(totals.shipping) && totals.shipping >= 0);
      }
    }
  // What is not on sale is refused, whatever the browser sends.
  for (const product of coreProducts.filter((p) => !isAvailable(p)))
    assert.throws(() =>
      validateCart([
        { productId: product.id, size: product.sizes[0], quantity: 1 },
      ]),
    );
});

test("the public shop log is one the log check accepts", async () => {
  const { checkLog } = await import("../../harness/tools/check-log");
  const { readFileSync } = await import("node:fs");
  const log = JSON.parse(readFileSync("content/shop-log.json", "utf8"));
  const jobIds = loadHarness("harness").jobs.map((job) => job.id);
  assert.deepEqual(checkLog(log, null, { jobIds }), []);
});

test("the supplier is one the shop has, and the job files are valid", () => {
  assert.ok(isProvider(SITE.fulfilment.provider), SITE.fulfilment.provider);
  assert.deepEqual(loadHarness("harness").errors, []);
});
