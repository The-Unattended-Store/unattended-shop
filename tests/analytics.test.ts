import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countable,
  googleAddress,
  withoutQuery,
} from "../src/components/SiteAnalytics";

test("page counts never carry a query string or fragment", () => {
  assert.equal(
    withoutQuery(
      "https://shop.example/checkout/success?session_id=cs_test_abc",
    ),
    "https://shop.example/checkout/success",
  );
  assert.equal(
    withoutQuery("https://shop.example/api/kit/download?token=secret#x"),
    "https://shop.example/api/kit/download",
  );
  assert.equal(
    withoutQuery("https://shop.example/shop#top"),
    "https://shop.example/shop",
  );
  assert.equal(
    withoutQuery("https://shop.example/shop"),
    "https://shop.example/shop",
  );
});

test("a visitor who said no is not counted; everyone else is, without the query", () => {
  const event = {
    type: "pageview" as const,
    url: "https://shop.example/shop?x=1",
  };
  assert.equal(countable(event, "off"), null);
  assert.equal(countable(event, null)?.url, "https://shop.example/shop");
  assert.equal(countable(event, "ok")?.url, "https://shop.example/shop");
});

test("Google is told the page and referrer without their query strings", () => {
  assert.deepEqual(
    googleAddress(
      "https://shop.example/checkout/success?session_id=cs_test_abc",
      "https://search.example/?q=tees#x",
    ),
    {
      page_location: "https://shop.example/checkout/success",
      page_referrer: "https://search.example/",
    },
  );
  assert.equal(
    googleAddress("https://shop.example/shop", "").page_referrer,
    "",
  );
});
