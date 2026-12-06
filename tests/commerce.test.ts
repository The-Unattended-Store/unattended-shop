import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_CATEGORIES,
  allDesigns,
  CATEGORIES,
  DEMO_RANGE,
  dropOne,
  isAvailable,
  products,
  lineKey,
  type CartLine,
} from "../src/lib/catalog";
import {
  calculateTotals,
  normaliseCart,
  validateCart,
  validateCountry,
} from "../src/lib/commerce";
import {
  buildSessionParams,
  commerceMode,
  createCheckoutSession,
  getStripeConfig,
  signWebhookPayload,
  validateCheckoutUrl,
  verifyWebhookSignature,
} from "../src/lib/stripe";
import {
  checkoutLimiter,
  clientKey,
  createRateLimiter,
  signupLimiter,
} from "../src/lib/ratelimit";
import { holdingMode, indexingAllowed, SITE, siteUrl } from "../src/lib/site";
import { POST } from "../src/app/api/checkout/route";
import { POST as WEBHOOK } from "../src/app/api/stripe/webhook/route";
import { POST as SIGNUP } from "../src/app/api/signup/route";
import {
  addContact,
  getResendConfig,
  normaliseEmail,
  ResendError,
} from "../src/lib/resend";

const tee: CartLine = { productId: "sample-two-tee", size: "M", quantity: 1 };
const tee2: CartLine = {
  productId: "sample-one-tee",
  size: "L",
  quantity: 1,
};
const TEST_KEY = "sk_test_" + "a".repeat(24);
const LIVE_KEY = "sk_live_" + "b".repeat(24);
const config = getStripeConfig({ STRIPE_SECRET_KEY: TEST_KEY });
const ORIGIN = "https://unattended.test";

/** Runs a block with temporary environment values, then restores them. */
async function withEnv(
  values: Record<string, string | undefined>,
  run: () => Promise<void> | void,
) {
  const environment = process.env as Record<string, string | undefined>;
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, environment[key]]),
  );
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete environment[key];
    else environment[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete environment[key];
      else environment[key] = value;
    }
  }
}

beforeEach(() => {
  checkoutLimiter.reset();
  signupLimiter.reset();
});

test("the site shows exactly the designs in the range, and sells only the ones on sale", () => {
  assert.ok(products.length > 0);
  assert.deepEqual(
    products.map((product) => product.id),
    [...DEMO_RANGE],
  );
  assert.deepEqual(dropOne, products.filter(isAvailable));
  assert.ok(dropOne.length > 0);
  // A design shown as coming soon has a page and is refused at checkout.
  for (const soon of products.filter((product) => !isAvailable(product))) {
    const line = { productId: soon.id, size: soon.sizes[0], quantity: 1 };
    assert.throws(() => validateCart([line]), /not on sale yet/);
    assert.deepEqual(normaliseCart([line]), []);
  }
  // Only categories with something in them get a page.
  assert.deepEqual(
    CATEGORIES,
    ALL_CATEGORIES.filter((category) =>
      products.some((product) => product.category === category),
    ),
  );
});

test("every design in the catalogue file is well formed", () => {
  const count = allDesigns.length;
  assert.equal(new Set(allDesigns.map((product) => product.id)).size, count);
  assert.equal(new Set(allDesigns.map((product) => product.slug)).size, count);
  for (const product of allDesigns) {
    assert.ok(Number.isInteger(product.price) && product.price >= 0);
    // An unpriced design can never be bought, whatever its availability says.
    if (product.price === 0)
      assert.equal(
        isAvailable({ ...product, availability: "available" }),
        false,
      );
    assert.match(
      product.image.src,
      /^\/products\/[a-z0-9\/-]+\.(webp|svg|jpg|png)$/,
    );
    assert.ok(product.image.alt.length > 10);
    assert.ok(product.sizes.length > 0);
  }
});

test("a design outside the demo range can never be put through checkout", async () => {
  // Held-back designs include ones that used to be on sale, such as the caps.
  for (const held of allDesigns.filter(
    (design) => !DEMO_RANGE.includes(design.id),
  )) {
    const line = { productId: held.id, size: held.sizes[0], quantity: 1 };
    assert.throws(() => validateCart([line]), /no longer in the collection/);
    assert.deepEqual(normaliseCart([line]), []);
  }
  const line = { productId: "sample-cap", size: "One size", quantity: 1 };
  assert.throws(
    () => calculateTotals([line], "NZ"),
    /no longer in the collection/,
  );
  // Mixed with a real item, the whole bag is refused rather than quietly trimmed.
  const response = await POST(
    new Request(`${ORIGIN}/api/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ country: "NZ", lines: [tee, line] }),
    }),
  );
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /no longer in the collection/);
});

test("sanitizes client fields and calculates prices exclusively from the catalogue", () => {
  const input = [
    {
      ...tee,
      price: 1,
      subtotal: -999999,
      checkoutUrl: "https://attacker.test",
    },
  ];
  assert.deepEqual(validateCart(input), [tee]);
  assert.deepEqual(calculateTotals(validateCart(input), "NZ"), {
    subtotal: 6900,
    shipping: 1400,
    total: 8300,
    currency: "NZD",
  });
});

test("rejects invalid products, sizes, quantities and cart structures", () => {
  for (const input of [
    null,
    {},
    "bag",
    [null],
    [{ ...tee, productId: "fake" }],
    [{ ...tee, productId: "builders-kit" }],
    [{ ...tee, size: "one size" }],
    [{ ...tee, size: "One size" }],
  ])
    assert.throws(() => validateCart(input));
  for (const quantity of [0, -1, 11, 1.2, "1", NaN, Infinity, null])
    assert.throws(() => validateCart([{ ...tee, quantity }]), /quantity/);
  assert.throws(
    () => validateCart(Array.from({ length: 51 }, () => tee)),
    /50 lines/,
  );
  assert.throws(() => validateCountry("US"), /New Zealand or Australia/);
});

test("merges duplicate options while enforcing the aggregate quantity limit", () => {
  assert.deepEqual(validateCart([tee, { ...tee, quantity: 2 }]), [
    { ...tee, quantity: 3 },
  ]);
  assert.throws(
    () =>
      validateCart([
        { ...tee, quantity: 6 },
        { ...tee, quantity: 5 },
      ]),
    /at most 10/,
  );
  assert.equal(
    validateCart([tee, { ...tee, size: "L", quantity: 10 }]).length,
    2,
  );
  assert.notEqual(lineKey(tee), lineKey({ ...tee, size: "L" }));
});

test("calculates NZD totals and distinct NZ/AU shipping thresholds", () => {
  assert.deepEqual(calculateTotals([], "NZ"), {
    subtotal: 0,
    shipping: 0,
    total: 0,
    currency: "NZD",
  });
  assert.deepEqual(calculateTotals([tee, tee2], "NZ"), {
    subtotal: 13800,
    shipping: 1650,
    total: 15450,
    currency: "NZD",
  });
  assert.deepEqual(calculateTotals([tee, tee2], "AU"), {
    subtotal: 13800,
    shipping: 2050,
    total: 15850,
    currency: "NZD",
  });
  // Three tees ($207) clear the NZ free-shipping line ($150) but not the AU one ($220).
  const three = [{ ...tee, quantity: 3 }];
  assert.equal(calculateTotals(three, "NZ").shipping, 0);
  // The first item, then an amount for each of the other two.
  assert.equal(calculateTotals(three, "AU").shipping, 2300);
  assert.equal(calculateTotals([{ ...tee, quantity: 4 }], "AU").shipping, 0);
  assert.throws(() => calculateTotals([tee], "US" as "NZ"));
  assert.deepEqual(normaliseCart([{ ...tee, productId: "retired" }]), []);
  assert.deepEqual(normaliseCart([tee]), [tee]);
});

test("demo is the default; Stripe needs a real key and live needs an explicit switch", () => {
  assert.equal(commerceMode({}), "demo");
  assert.equal(commerceMode({ STRIPE_SECRET_KEY: "  " }), "demo");
  assert.equal(commerceMode({ STRIPE_WEBHOOK_SECRET: "whsec_x" }), "demo");
  assert.equal(commerceMode({ STRIPE_SECRET_KEY: TEST_KEY }), "stripe");
  assert.equal(
    commerceMode({ STRIPE_SECRET_KEY: TEST_KEY, COMMERCE_MODE: "demo" }),
    "demo",
  );
  assert.deepEqual(config, { secretKey: TEST_KEY, live: false });
  for (const key of [
    undefined,
    "",
    "pk_test_" + "a".repeat(24),
    "sk_test_",
    "nonsense",
  ])
    assert.throws(() => getStripeConfig({ STRIPE_SECRET_KEY: key }));
  assert.throws(
    () => getStripeConfig({ STRIPE_SECRET_KEY: LIVE_KEY }),
    /STRIPE_ALLOW_LIVE/,
  );
  assert.deepEqual(
    getStripeConfig({ STRIPE_SECRET_KEY: LIVE_KEY, STRIPE_ALLOW_LIVE: "true" }),
    { secretKey: LIVE_KEY, live: true },
  );
});

test("checkout session is built from catalogue prices, the chosen country and its shipping rate", () => {
  const params = buildSessionParams(
    [tee, { ...tee2, quantity: 2 }],
    "AU",
    ORIGIN,
  );
  const get = (key: string) => params.get(key);
  assert.equal(get("mode"), "payment");
  assert.equal(
    get("success_url"),
    `${ORIGIN}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
  );
  assert.equal(get("cancel_url"), `${ORIGIN}/checkout/cancelled`);
  assert.equal(get("shipping_address_collection[allowed_countries][0]"), "AU");
  assert.equal(get("shipping_address_collection[allowed_countries][1]"), null);
  assert.equal(get("line_items[0][price_data][currency]"), "nzd");
  assert.equal(get("line_items[0][price_data][unit_amount]"), "6900");
  assert.equal(get("line_items[0][quantity]"), "1");
  assert.equal(
    get("line_items[0][price_data][product_data][name]"),
    "Sample Two (M)",
  );
  assert.equal(get("line_items[1][price_data][unit_amount]"), "6900");
  assert.equal(get("line_items[1][quantity]"), "2");
  assert.equal(
    get("line_items[1][price_data][product_data][name]"),
    "Sample One (L)",
  );
  assert.equal(
    get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"),
    "2300",
  );
  assert.equal(
    get("shipping_options[0][shipping_rate_data][fixed_amount][currency]"),
    "nzd",
  );
  assert.match(
    get("shipping_options[0][shipping_rate_data][display_name]")!,
    /Australia/,
  );
  assert.equal(
    get("metadata[pack_list]"),
    "1x sample-two-tee M; 2x sample-one-tee L",
  );
  const free = buildSessionParams([{ ...tee, quantity: 3 }], "NZ", ORIGIN);
  assert.equal(
    free.get("shipping_options[0][shipping_rate_data][fixed_amount][amount]"),
    "0",
  );
  assert.equal(
    free.get("shipping_address_collection[allowed_countries][0]"),
    "NZ",
  );
});

test("a promotion code box appears on Stripe's page only when switched on", () => {
  const off = buildSessionParams([tee], "NZ", ORIGIN, {});
  assert.equal(off.get("allow_promotion_codes"), null);
  const on = buildSessionParams([tee], "NZ", ORIGIN, {
    STRIPE_PROMO_CODES: "true",
  });
  assert.equal(on.get("allow_promotion_codes"), "true");
  // The price still comes from the catalogue; a code is applied by Stripe, not by the browser.
  assert.equal(on.get("line_items[0][price_data][unit_amount]"), "6900");
});

test("session creation sends the secret only to Stripe and verifies the reply before redirecting", async () => {
  const url = "https://checkout.stripe.com/c/pay/cs_test_example";
  const fakeFetch: typeof fetch = async (target, init) => {
    assert.equal(target, "https://api.stripe.com/v1/checkout/sessions");
    assert.equal(init?.method, "POST");
    assert.equal(init?.redirect, "error");
    assert.equal(init?.cache, "no-store");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Authorization"), `Bearer ${TEST_KEY}`);
    assert.equal(
      new URLSearchParams(String(init?.body)).get(
        "line_items[0][price_data][unit_amount]",
      ),
      "6900",
    );
    return Response.json({ url, amount_total: 8300, currency: "nzd" });
  };
  assert.equal(
    await createCheckoutSession([tee], "NZ", ORIGIN, config, fakeFetch),
    url,
  );
  const reply =
    (body: unknown, status = 200): typeof fetch =>
    async () =>
      Response.json(body, { status });
  for (const bad of [
    reply({ url, amount_total: 1, currency: "nzd" }),
    reply({ url, amount_total: 8300, currency: "usd" }),
    reply({
      url: "https://attacker.test/pay",
      amount_total: 7700,
      currency: "nzd",
    }),
    reply({ amount_total: 8300, currency: "nzd" }),
    reply({ error: { message: "No such thing" } }, 400),
    reply("nope"),
  ])
    await assert.rejects(
      createCheckoutSession([tee], "NZ", ORIGIN, config, bad),
    );
  await assert.rejects(
    createCheckoutSession([tee], "NZ", ORIGIN, config, async () => {
      throw new Error(`leaked ${TEST_KEY}`);
    }),
    (error) => error instanceof Error && !error.message.includes("sk_test"),
  );
});

test("only an HTTPS page on Stripe's checkout host is an acceptable redirect", () => {
  const valid = "https://checkout.stripe.com/c/pay/cs_test_1#fragment";
  assert.equal(validateCheckoutUrl(valid), valid);
  for (const input of [
    "http://checkout.stripe.com/c/pay/x",
    "https://checkout.stripe.com.evil.test/c/pay/x",
    "https://evil.test/checkout.stripe.com",
    "https://user@checkout.stripe.com/c/pay/x",
    "https://checkout.stripe.com:999/c/pay/x",
    "javascript:alert(1)",
    null,
    undefined,
  ])
    assert.throws(() => validateCheckoutUrl(input));
});

test("webhook signatures: valid passes; wrong secret, altered body, stale or malformed fail", () => {
  const secret = "whsec_test_secret";
  const payload = JSON.stringify({
    id: "evt_1",
    type: "checkout.session.completed",
  });
  const now = 1_800_000_000;
  const header = signWebhookPayload(payload, secret, now);
  verifyWebhookSignature(payload, header, secret, now * 1000);
  verifyWebhookSignature(payload, header, secret, (now + 299) * 1000);
  // Stripe may send several v1 values during a secret rotation; any one match is enough.
  verifyWebhookSignature(
    payload,
    `${header},v1=${"0".repeat(64)}`,
    secret,
    now * 1000,
  );
  const fails = (p: string, h: string | null, s: string, at = now) =>
    assert.throws(() => verifyWebhookSignature(p, h, s, at * 1000));
  fails(payload, header, "whsec_other");
  fails(payload + " ", header, secret);
  fails(payload, header, secret, now + 301);
  fails(payload, header, secret, now - 301);
  fails(payload, null, secret);
  fails(payload, "", secret);
  fails(payload, `t=${now}`, secret);
  fails(payload, `t=${now},v1=zz`, secret);
  fails(payload, `t=abc,v1=${"0".repeat(64)}`, secret);
  fails(payload, header, "");
});

const webhookRequest = (payload: string, signature?: string) =>
  new Request(`${ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(signature ? { "Stripe-Signature": signature } : {}),
    },
    body: payload,
  });

test("webhook route accepts only correctly signed events and logs no customer details", async () => {
  const secret = "whsec_route_secret";
  const payload = JSON.stringify({
    id: "evt_test",
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        payment_status: "paid",
        amount_total: 7700,
        currency: "nzd",
        livemode: false,
        metadata: { delivery_country: "NZ", pack_list: "1x sample-two-tee M" },
        customer_details: {
          email: "private@example.com",
          name: "Private Person",
        },
      },
    },
  });
  const now = Math.floor(Date.now() / 1000);
  const logged: string[] = [];
  const original = console.log;
  console.log = (...args: unknown[]) => void logged.push(args.join(" "));
  try {
    await withEnv({ STRIPE_WEBHOOK_SECRET: undefined }, async () => {
      assert.equal(
        (await WEBHOOK(webhookRequest(payload, "t=1,v1=00"))).status,
        503,
      );
    });
    await withEnv({ STRIPE_WEBHOOK_SECRET: secret }, async () => {
      const ok = await WEBHOOK(
        webhookRequest(payload, signWebhookPayload(payload, secret, now)),
      );
      assert.equal(ok.status, 200);
      assert.deepEqual(await ok.json(), { received: true });
      assert.equal((await WEBHOOK(webhookRequest(payload))).status, 400);
      assert.equal(
        (
          await WEBHOOK(
            webhookRequest(
              payload,
              signWebhookPayload(payload, "whsec_wrong", now),
            ),
          )
        ).status,
        400,
      );
      assert.equal(
        (
          await WEBHOOK(
            webhookRequest(
              payload + "x",
              signWebhookPayload(payload, secret, now),
            ),
          )
        ).status,
        400,
      );
      const other = JSON.stringify({
        id: "evt_2",
        type: "payment_intent.created",
      });
      assert.equal(
        (
          await WEBHOOK(
            webhookRequest(other, signWebhookPayload(other, secret, now)),
          )
        ).status,
        200,
      );
    });
  } finally {
    console.log = original;
  }
  assert.equal(logged.length, 1);
  assert.match(logged[0], /\[order\].*cs_test_1.*7700/);
  assert.doesNotMatch(logged[0], /private@example\.com|Private Person/);
});

test("rate limiter allows the limit, blocks the next call, and recovers after the window", () => {
  const limiter = createRateLimiter(3, 1000);
  for (let i = 0; i < 3; i++) assert.equal(limiter.check("a", 0).ok, true);
  const blocked = limiter.check("a", 500);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.retryAfterSeconds, 1);
  assert.equal(limiter.check("b", 500).ok, true);
  assert.equal(limiter.check("a", 1000).ok, true);
  const headers = new Headers({ "x-forwarded-for": "203.0.113.9, 10.0.0.1" });
  assert.equal(clientKey(headers, { VERCEL: "1" }), "203.0.113.9");
  assert.equal(clientKey(headers, {}), "shared");
  assert.equal(clientKey(new Headers(), { VERCEL: "1" }), "unknown");
});

const request = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

test("checkout route is rate limited per client", async () => {
  await withEnv(
    { STRIPE_SECRET_KEY: undefined, HOLDING_PAGE: undefined },
    async () => {
      for (let i = 0; i < 10; i++)
        assert.equal(
          (await POST(request({ lines: [tee], country: "NZ" }))).status,
          200,
        );
      const blocked = await POST(request({ lines: [tee], country: "NZ" }));
      assert.equal(blocked.status, 429);
      assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
    },
  );
});

test("checkout route produces an honest demo without taking customer details", async () => {
  await withEnv(
    {
      STRIPE_SECRET_KEY: undefined,
      COMMERCE_MODE: undefined,
      HOLDING_PAGE: undefined,
    },
    async () => {
      const response = await POST(
        request(
          { lines: [{ ...tee, price: 1 }], country: "NZ" },
          { Origin: ORIGIN },
        ),
      );
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      const result = await response.json();
      assert.equal(result.mode, "demo");
      assert.equal(result.totals.total, 8300);
      assert.match(result.reference, /^DEMO-/);
      assert.match(result.message, /No order was placed/);
      assert.equal(result.checkoutUrl, undefined);
      assert.equal(
        (await POST(request({ lines: [], country: "NZ" }))).status,
        400,
      );
    },
  );
});

test("checkout rejects cross-origin, malformed and oversized requests before processing", async () => {
  await withEnv(
    { STRIPE_SECRET_KEY: undefined, HOLDING_PAGE: undefined },
    async () => {
      const status = async (r: Request) => (await POST(r)).status;
      assert.equal(
        await status(
          request(
            { lines: [tee], country: "NZ" },
            { Origin: "https://attacker.test" },
          ),
        ),
        403,
      );
      assert.equal(
        await status(
          request(
            { lines: [tee], country: "NZ" },
            { "Sec-Fetch-Site": "cross-site" },
          ),
        ),
        403,
      );
      assert.equal(
        await status(
          request(
            { lines: [tee], country: "NZ" },
            { "Content-Type": "text/plain" },
          ),
        ),
        415,
      );
      assert.equal(
        await status(
          new Request(`${ORIGIN}/api/checkout`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{",
          }),
        ),
        400,
      );
      assert.equal(
        await status(
          request({ padding: "x".repeat(17_000), lines: [tee], country: "NZ" }),
        ),
        413,
      );
      assert.equal(await status(request({ lines: [tee], country: "US" })), 400);
    },
  );
});

test("Next dev loopback normalisation allows the actual browser origin without trusting proxy headers", async () => {
  const environment = process.env as Record<string, string | undefined>;
  const previousNodeEnv = environment.NODE_ENV;
  const previousMode = environment.COMMERCE_MODE;
  environment.NODE_ENV = "development";
  environment.COMMERCE_MODE = "demo";
  const loopbackRequest = (headers: Record<string, string> = {}) =>
    new Request("http://localhost:3012/api/checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Host: "127.0.0.1:3012",
        Origin: "http://127.0.0.1:3012",
        "Sec-Fetch-Site": "same-origin",
        ...headers,
      },
      body: JSON.stringify({ lines: [tee], country: "NZ" }),
    });
  try {
    assert.equal((await POST(loopbackRequest())).status, 200);
    assert.equal(
      (await POST(loopbackRequest({ Origin: "http://attacker.test:3012" })))
        .status,
      403,
    );
    assert.equal(
      (await POST(loopbackRequest({ Origin: "http://127.0.0.1:9999" }))).status,
      403,
    );
    assert.equal(
      (await POST(loopbackRequest({ Origin: "https://127.0.0.1:3012" })))
        .status,
      403,
    );
    assert.equal(
      (await POST(loopbackRequest({ Origin: "http://localhost:3012" }))).status,
      403,
    );
    assert.equal(
      (
        await POST(
          loopbackRequest({
            Host: "attacker.test:3012",
            Origin: "http://attacker.test:3012",
          }),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await POST(
          loopbackRequest({
            Host: "127.0.0.1:9999",
            Origin: "http://127.0.0.1:9999",
          }),
        )
      ).status,
      403,
    );
    assert.equal(
      (await POST(loopbackRequest({ "Sec-Fetch-Site": "cross-site" }))).status,
      403,
    );
    assert.equal(
      (
        await POST(
          loopbackRequest({
            Origin: "https://attacker.test",
            "X-Forwarded-Host": "attacker.test",
            "X-Forwarded-Proto": "https",
          }),
        )
      ).status,
      403,
    );
    environment.NODE_ENV = "production";
    assert.equal((await POST(loopbackRequest())).status, 403);
    assert.equal(
      (
        await POST(
          request(
            { lines: [tee], country: "NZ" },
            { Host: "unattended.test", Origin: "https://unattended.test" },
          ),
        )
      ).status,
      200,
    );
  } finally {
    if (previousNodeEnv === undefined) delete environment.NODE_ENV;
    else environment.NODE_ENV = previousNodeEnv;
    if (previousMode === undefined) delete environment.COMMERCE_MODE;
    else environment.COMMERCE_MODE = previousMode;
  }
});

test("a bad or live-without-approval Stripe key never degrades to a demo success", async () => {
  for (const env of [
    { STRIPE_SECRET_KEY: "sk_test_short" },
    { STRIPE_SECRET_KEY: LIVE_KEY, STRIPE_ALLOW_LIVE: undefined },
  ])
    await withEnv(
      { COMMERCE_MODE: undefined, HOLDING_PAGE: undefined, ...env },
      async () => {
        const response = await POST(request({ lines: [tee], country: "NZ" }));
        assert.equal(response.status, 503);
        const result = await response.json();
        assert.equal(result.mode, undefined);
        assert.equal(result.reference, undefined);
        assert.equal(result.checkoutUrl, undefined);
      },
    );
});

test("holding mode closes checkout; site switches default to closed and unindexed", async () => {
  await withEnv(
    { HOLDING_PAGE: "true", STRIPE_SECRET_KEY: undefined },
    async () => {
      assert.equal(
        (await POST(request({ lines: [tee], country: "NZ" }))).status,
        503,
      );
    },
  );
  assert.equal(holdingMode({}), false);
  assert.equal(holdingMode({ HOLDING_PAGE: "true" }), true);
  assert.equal(indexingAllowed({}), false);
  assert.equal(indexingAllowed({ ALLOW_INDEXING: "1" }), false);
  assert.equal(indexingAllowed({ ALLOW_INDEXING: "true" }), true);
  assert.equal(siteUrl({}), `https://${SITE.host}`);
  assert.equal(
    siteUrl({ NEXT_PUBLIC_SITE_URL: "https://x.test/" }),
    "https://x.test",
  );
});

const signupRequest = (body: unknown, headers: Record<string, string> = {}) =>
  SIGNUP(
    new Request(`${ORIGIN}/api/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
const RESEND_KEY = "re_test_0123456789abcdef";
const RESEND_LIST = "78261eea-8f8b-4381-83c6-79fa7120f1cf";

async function withResendEnv<T>(
  values: Record<string, string | undefined>,
  run: () => Promise<T>,
): Promise<T> {
  const names = ["RESEND_API_KEY", "RESEND_SEGMENT_ID", "RESEND_AUDIENCE_ID"];
  const before = names.map((name) => process.env[name]);
  names.forEach((name) => {
    if (values[name] === undefined) delete process.env[name];
    else process.env[name] = values[name];
  });
  try {
    return await run();
  } finally {
    names.forEach((name, index) => {
      if (before[index] === undefined) delete process.env[name];
      else process.env[name] = before[index];
    });
  }
}

test("sign-up without Resend logs the address and says it was not stored", async () => {
  const original = console.log;
  const logged: string[] = [];
  console.log = (...args: unknown[]) => void logged.push(args.join(" "));
  try {
    for (const env of [{}, { RESEND_API_KEY: RESEND_KEY }]) {
      await withResendEnv(env, async () => {
        signupLimiter.reset();
        const ok = await signupRequest({ email: " Dev@Example.com " });
        assert.equal(ok.status, 200);
        assert.deepEqual(await ok.json(), { ok: true, stored: false });
        assert.equal(
          (await signupRequest({ email: "not-an-email" })).status,
          400,
        );
        assert.equal((await signupRequest({})).status, 400);
        assert.equal(
          (
            await signupRequest(
              { email: "a@b.co" },
              { Origin: "https://attacker.test" },
            )
          ).status,
          403,
        );
      });
    }
  } finally {
    console.log = original;
  }
  assert.deepEqual(logged, [
    '[signup] {"email":"dev@example.com","list":"shop"}',
    '[signup] {"email":"dev@example.com","list":"shop"}',
  ]);
});

test("Resend config needs both values and rejects malformed ones", () => {
  assert.equal(getResendConfig({}), null);
  assert.equal(getResendConfig({ RESEND_SEGMENT_ID: RESEND_LIST }), null);
  assert.deepEqual(
    getResendConfig({
      RESEND_API_KEY: ` ${RESEND_KEY} `,
      RESEND_SEGMENT_ID: RESEND_LIST,
    }),
    { apiKey: RESEND_KEY, segmentId: RESEND_LIST },
  );
  assert.throws(
    () =>
      getResendConfig({
        RESEND_API_KEY: "sk_test_wrongservice123",
        RESEND_SEGMENT_ID: RESEND_LIST,
      }),
    ResendError,
  );
  assert.throws(
    () =>
      getResendConfig({ RESEND_API_KEY: RESEND_KEY, RESEND_SEGMENT_ID: "x" }),
    ResendError,
  );
  // The older variable name still works.
  assert.deepEqual(
    getResendConfig({
      RESEND_API_KEY: RESEND_KEY,
      RESEND_AUDIENCE_ID: RESEND_LIST,
    }),
    { apiKey: RESEND_KEY, segmentId: RESEND_LIST },
  );
  assert.equal(normaliseEmail(" A@B.Co "), "a@b.co");
  assert.equal(normaliseEmail("a@b"), null);
  assert.equal(normaliseEmail(42), null);
});

test("addContact posts the contact to Resend and maps the replies", async () => {
  const config = { apiKey: RESEND_KEY, segmentId: RESEND_LIST };
  const calls: { url: string; init: RequestInit }[] = [];
  const reply =
    (status: number, body: unknown): typeof fetch =>
    async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return Response.json(body, { status });
    };
  assert.equal(
    await addContact(
      "a@b.co",
      config,
      reply(200, { object: "contact", id: "c1" }),
    ),
    "added",
  );
  assert.equal(calls[0].url, "https://api.resend.com/contacts");
  const headers = calls[0].init.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Bearer ${RESEND_KEY}`);
  assert.ok(headers["User-Agent"]);
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    email: "a@b.co",
    unsubscribed: false,
    segments: [{ id: RESEND_LIST }],
  });
  // An address Resend refuses to create is added to the segment by email.
  for (const status of [400, 409, 422]) {
    calls.length = 0;
    const sequence: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), init: init! });
      return calls.length === 1
        ? Response.json({ name: "validation_error" }, { status })
        : Response.json({ id: RESEND_LIST });
    };
    assert.equal(await addContact("a+b@b.co", config, sequence), "exists");
    assert.equal(
      calls[1].url,
      `https://api.resend.com/contacts/a%2Bb%40b.co/segments/${RESEND_LIST}`,
    );
    assert.equal(calls[1].init.method, "POST");
    assert.equal(calls[1].init.body, undefined);
  }
  // If that also fails, the first refusal is reported.
  await assert.rejects(
    addContact("a@b.co", config, reply(422, { name: "invalid_parameter" })),
    /422 invalid_parameter/,
  );
  // A key or permission fault is not retried.
  calls.length = 0;
  await assert.rejects(
    addContact(
      "a@b.co",
      config,
      reply(401, { name: "restricted_api_key", message: `key ${RESEND_KEY}` }),
    ),
    (error: Error) =>
      error instanceof ResendError &&
      error.message.includes("401 restricted_api_key") &&
      !error.message.includes(RESEND_KEY),
  );
  assert.equal(calls.length, 1);
  await assert.rejects(
    addContact("a@b.co", config, reply(200, { object: "contact" })),
    ResendError,
  );
  await assert.rejects(
    addContact("a@b.co", config, async () => {
      throw new Error("network down");
    }),
    /Could not reach Resend/,
  );
});

test("sign-up with Resend stores the contact, and fails honestly when Resend does", async () => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const errors: string[] = [];
  console.error = (...args: unknown[]) => void errors.push(args.join(" "));
  let status = 200;
  let sent = 0;
  globalThis.fetch = (async () => {
    sent += 1;
    return Response.json(
      status === 200
        ? { object: "contact", id: "c1" }
        : { name: "application_error" },
      { status },
    );
  }) as typeof fetch;
  try {
    await withResendEnv(
      { RESEND_API_KEY: RESEND_KEY, RESEND_SEGMENT_ID: RESEND_LIST },
      async () => {
        const ok = await signupRequest({ email: "dev@example.com" });
        assert.deepEqual(await ok.json(), { ok: true, stored: true });
        assert.equal((await signupRequest({ email: "nope" })).status, 400);
        assert.equal(sent, 1);
        status = 500;
        const failed = await signupRequest({ email: "dev@example.com" });
        assert.equal(failed.status, 502);
        const body = (await failed.json()) as { error: string; ok?: boolean };
        assert.match(body.error, /Nothing was saved/);
        assert.equal(body.ok, undefined);
      },
    );
    await withResendEnv(
      { RESEND_API_KEY: "not-a-key", RESEND_SEGMENT_ID: RESEND_LIST },
      async () => {
        assert.equal(
          (await signupRequest({ email: "dev@example.com" })).status,
          502,
        );
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
  assert.equal(sent, 2);
  assert.ok(errors.every((line) => !line.includes("dev@example.com")));
});
