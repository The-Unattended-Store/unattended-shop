import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  chatFacts,
  chatSystemPrompt,
  POLICY_FACTS,
} from "../../src/lib/chat-facts";
import {
  COUNTRIES,
  dropOne,
  formatMoney,
  SHIPPING,
} from "../../src/lib/catalog";

/**
 * What the site chat is told about THIS shop: its products, its prices and
 * its policies, in its own words. It names sentences that are on this shop's
 * pages, so when a page or the facts are rewritten, this is rewritten with
 * them. It is the shop's own test, not the kit's.
 */
test("the facts come from the catalogue and the policy pages, and say when something is unconfirmed", () => {
  const facts = chatFacts({});
  for (const product of dropOne) {
    assert.ok(facts.includes(product.name), product.name);
    assert.ok(facts.includes(formatMoney(product.price)));
    assert.ok(facts.includes(product.sizes.join(", ")));
  }
  for (const code of COUNTRIES) {
    assert.ok(facts.includes(formatMoney(SHIPPING[code].amount)), code);
    assert.ok(facts.includes(formatMoney(SHIPPING[code].freeAbove)), code);
  }
  assert.match(facts, /Not on sale yet/);
  assert.match(chatFacts({ KIT_SALES: "open" }), /On sale for/);
  // Each policy line rests on words that are still on the page it summarises.
  const page = (name: string) =>
    readFileSync(`src/app/(shop)/${name}/page.tsx`, "utf8").replace(
      /\s+/g,
      " ",
    );
  for (const phrase of [
    "two to three weeks",
    "within a working day",
    "within four weeks",
    "the address cannot be changed",
  ])
    assert.ok(page("shipping").includes(phrase), phrase);
  for (const phrase of [
    "14 days",
    "replace it or refund you",
    "changed your mind",
  ])
    assert.ok(page("returns").includes(phrase), phrase);
  assert.ok(POLICY_FACTS.join(" ").includes("an estimate, not a promise"));
  // No customer, order or key could be in a text built only from these.
  assert.doesNotMatch(chatSystemPrompt({}), /sk_|whsec_|cs_(test|live)_/);
  // The voice matches the shop's own.
  const voice = readFileSync("harness/shared/voice.md", "utf8");
  assert.match(voice, /No hype, no exclamation marks, no emoji/);
  assert.match(chatSystemPrompt({}), /No hype, no exclamation marks, no emoji/);
});
