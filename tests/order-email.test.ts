import assert from "node:assert/strict";
import { test } from "node:test";
import { dropOne, formatMoney } from "../src/lib/catalog";
import { getSendConfig, orderEmail } from "../src/lib/email";
import { confirmOrder } from "../src/lib/order-email";
import {
  orderReference,
  readReference,
  sameReference,
  showReference,
} from "../src/lib/order-ref";

const STRIPE_KEY = "sk_test_" + "a".repeat(24);
const SESSION = "cs_test_" + "b".repeat(24) + "ZX81QRST";
const product = dropOne[0];

const on = {
  ORDER_EMAIL: "true",
  RESEND_API_KEY: "re_" + "c".repeat(20),
  EMAIL_FROM: "Shop <hello@shop.example>",
  STRIPE_SECRET_KEY: STRIPE_KEY,
  NEXT_PUBLIC_SITE_URL: "https://shop.example",
};

const paid = (over: Record<string, unknown> = {}) => ({
  id: SESSION,
  payment_status: "paid",
  currency: "nzd",
  amount_total: product.price! + 1100,
  total_details: { amount_shipping: 1100 },
  customer_details: { email: "Buyer@Example.com" },
  // Never used by the email: here to prove it is not copied in.
  collected_information: {
    shipping_details: {
      name: "Pat Buyer",
      address: { line1: "1 Secret Street", city: "Auckland" },
    },
  },
  ...over,
});

type Call = { url: string; body: string; key: string | null };

function net(resend: "ok" | "refuses" = "ok") {
  const calls: Call[] = [];
  const impl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({
      url,
      body: typeof init?.body === "string" ? init.body : "",
      key: new Headers(init?.headers).get("Idempotency-Key"),
    });
    if (url.includes("/line_items"))
      return Response.json({
        data: [
          {
            quantity: 2,
            price: {
              product: { metadata: { product_id: product.id, size: "L" } },
            },
          },
        ],
      });
    if (url.startsWith("https://api.resend.com/emails"))
      return resend === "ok"
        ? Response.json({ id: "email_1" })
        : new Response("no", { status: 422 });
    throw new TypeError(`unexpected call to ${url}`);
  }) as typeof fetch;
  return { calls, impl };
}

test("the order email is off unless ORDER_EMAIL is exactly true and sending is set up", async () => {
  assert.equal(
    getSendConfig("order-confirmation", { ...on, ORDER_EMAIL: "yes" }),
    null,
  );
  assert.equal(
    getSendConfig("order-confirmation", {
      ...on,
      SHIPPING_EMAIL: "true",
      ORDER_EMAIL: "",
    }),
    null,
  );
  assert.notEqual(getSendConfig("order-confirmation", on), null);
  const quiet = net();
  assert.equal(
    await confirmOrder(paid(), { ...on, ORDER_EMAIL: "" }, quiet.impl),
    "off",
  );
  assert.equal(quiet.calls.length, 0);
});

test("a paid order gets one email with what was bought and paid, and no address", async () => {
  const { calls, impl } = net();
  assert.equal(await confirmOrder(paid(), on, impl), "emailed");
  const sent = calls.find((call) => call.url.includes("resend.com"));
  assert.ok(sent);
  const body = JSON.parse(sent.body) as {
    to: string[];
    subject: string;
    text: string;
  };
  assert.deepEqual(body.to, ["buyer@example.com"]);
  const reference = showReference(orderReference(SESSION));
  assert.equal(reference, "ZX81-QRST");
  assert.ok(body.subject.includes(reference));
  assert.ok(body.text.includes(`Order reference: ${reference}`));
  assert.ok(body.text.includes(`${product.name}, L × 2`));
  assert.ok(body.text.includes(`Shipping: ${formatMoney(1100)}`));
  assert.ok(
    body.text.includes(`Total paid: ${formatMoney(product.price! + 1100)} NZD`),
  );
  assert.ok(body.text.includes("https://shop.example/returns"));
  // The designed version says the same things, under the shop's wordmark.
  const html = (body as unknown as { html: string }).html;
  assert.ok(html.startsWith("<!doctype html>"));
  assert.ok(html.includes(`${product.name}, L \u00d7 2`));
  assert.ok(html.includes(reference));
  assert.ok(html.includes('href="https://shop.example/returns"'));
  // No delivery details, and the full checkout session id stays out.
  for (const version of [body.text, html]) {
    assert.ok(!version.includes("Secret Street"));
    assert.ok(!version.includes("Pat Buyer"));
    assert.ok(!version.includes(SESSION));
  }
  // Stripe sending the event twice cannot send the email twice.
  assert.equal(sent.key, `order-confirmation/${SESSION}`);
});

test("the reference people see reads back to the same order however they type it", () => {
  const raw = "Fucaogl5";
  const shown = showReference(raw);
  assert.equal(shown, "FUCA-OGL5");
  for (const typed of [shown, "fuca-ogl5", " FUCA OGL5 ", "#fucaogl5"]) {
    const read = readReference(typed);
    assert.ok(read && sameReference(read, raw), typed);
  }
  assert.equal(readReference("FUCA-OGL"), null);
});

test("anything a customer could have typed is escaped in the designed email", () => {
  const email = orderEmail("a@b.co", "Shop", {
    reference: "ABCD-1234",
    lines: ['<script>alert("x")</script>, M \u00d7 1'],
    shipping: "Free",
    total: "$69 NZD",
    shippingPage: "https://shop.example/shipping",
    returnsPage: "https://shop.example/returns",
  });
  assert.ok(!email.html.includes("<script>"));
  assert.ok(email.html.includes("&lt;script&gt;"));
});

test("free shipping reads as Free", () => {
  const email = orderEmail("a@b.co", "Shop", {
    reference: "ABCD1234",
    lines: ["Tee, M × 1"],
    shipping: "Free",
    total: "$69 NZD",
    shippingPage: "https://shop.example/shipping",
    returnsPage: "https://shop.example/returns",
  });
  assert.ok(email.text.includes("Shipping: Free"));
});

test("an unpaid order, one with no address, or one in another currency is not emailed", async () => {
  for (const session of [
    paid({ payment_status: "unpaid" }),
    paid({ customer_details: {} }),
    paid({ currency: "usd" }),
    paid({ amount_total: null }),
    paid({ id: "not-a-session" }),
  ]) {
    const { calls, impl } = net();
    assert.equal(await confirmOrder(session, on, impl), "not-emailed");
    assert.ok(!calls.some((call) => call.url.includes("resend.com")));
  }
});

test("a refusal from the email service is thrown for the caller to log", async () => {
  await assert.rejects(confirmOrder(paid(), on, net("refuses").impl));
});
