import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { POST as CHECKOUT } from "../src/app/api/checkout/route";
import { GET as DOWNLOAD } from "../src/app/api/kit/download/route";
import { GET as HEALTH } from "../src/app/api/health/route";
import { POST as WEBHOOK } from "../src/app/api/stripe/webhook/route";
import {
  authoriseDownload,
  deliverKit,
  resolveThanks,
} from "../src/lib/delivery";
import {
  getSendConfig,
  kitDeliveryEmail,
  shippingEmail,
} from "../src/lib/email";
import { healthReport } from "../src/lib/health";
import { DEMO_KIT_FILE, getKitFileConfig, KIT, kitSales } from "../src/lib/kit";
import { mintLicence, readLicence } from "../src/lib/licence";
import { checkoutLimiter, downloadLimiter } from "../src/lib/ratelimit";
import {
  buildKitSessionParams,
  getKitPayment,
  getStripeConfig,
  signWebhookPayload,
} from "../src/lib/stripe";
import {
  captureLogs,
  fakeFetch,
  jsonReply,
  LICENCE_SECRET,
  ORIGIN,
  postJson,
  TEST_KEY,
  withEnv,
  withFetch,
} from "./helpers";

const SESSION = "cs_test_" + "k".repeat(30);
const stripeEnv = {
  STRIPE_SECRET_KEY: TEST_KEY,
  KIT_LICENCE_SECRET: LICENCE_SECRET,
  COMMERCE_MODE: undefined,
};
const demoEnv = {
  STRIPE_SECRET_KEY: undefined,
  COMMERCE_MODE: undefined,
  KIT_LICENCE_SECRET: undefined,
};

/** What Stripe would say about a kit session. */
const kitSession = (over: Record<string, unknown> = {}) => ({
  id: SESSION,
  payment_status: "paid",
  livemode: false,
  amount_total: KIT.price,
  currency: "nzd",
  metadata: { kind: "digital", sku: KIT.id },
  payment_intent: { latest_charge: { refunded: false } },
  ...over,
});

beforeEach(() => {
  checkoutLimiter.reset();
  downloadLimiter.reset();
});

test("the kit is on the waitlist unless KIT_SALES is exactly open", () => {
  assert.equal(kitSales({}), "waitlist");
  assert.equal(kitSales({ KIT_SALES: "true" }), "waitlist");
  assert.equal(kitSales({ KIT_SALES: "open" }), "open");
  assert.equal(KIT.released, false);
});

test("licence keys: the same payment gives the same key, and nothing altered passes", () => {
  const env = { KIT_LICENCE_SECRET: LICENCE_SECRET };
  const key = mintLicence({ session: SESSION, sku: KIT.id, demo: false }, env);
  assert.equal(
    key,
    mintLicence({ session: SESSION, sku: KIT.id, demo: false }, env),
  );
  assert.deepEqual(readLicence(key, env), {
    session: SESSION,
    sku: KIT.id,
    demo: false,
  });

  // A different secret, an altered payload and an altered signature all fail.
  assert.equal(readLicence(key, { KIT_LICENCE_SECRET: "y".repeat(40) }), null);
  const [payload, signature] = key.split(".");
  const other = Buffer.from(
    JSON.stringify({ v: 1, s: "cs_test_" + "z".repeat(30), k: KIT.id }),
  ).toString("base64url");
  assert.equal(readLicence(`${other}.${signature}`, env), null);
  assert.equal(
    readLicence(`${payload}.${signature.slice(0, -2)}AA`, env),
    null,
  );

  // Without the secret a real key cannot be made or checked.
  assert.throws(() =>
    mintLicence({ session: SESSION, sku: KIT.id, demo: false }, {}),
  );
  assert.equal(readLicence(key, {}), null);

  for (const junk of [
    undefined,
    null,
    42,
    "",
    "abc",
    "a.b",
    "x".repeat(700),
    `${payload}.`,
  ])
    assert.equal(readLicence(junk, env), null);
});

test("a demo key works with no secret and can never pass as a real one", () => {
  const demo = mintLicence(
    { session: "DEMO-ABCD1234", sku: KIT.id, demo: true },
    {},
  );
  assert.deepEqual(readLicence(demo, {}), {
    session: "DEMO-ABCD1234",
    sku: KIT.id,
    demo: true,
  });
  // Strip the demo flag from the payload: the signature no longer matches, with or without a real secret.
  const stripped = Buffer.from(
    JSON.stringify({ v: 1, s: "DEMO-ABCD1234", k: KIT.id }),
  ).toString("base64url");
  const signature = demo.split(".")[1];
  assert.equal(readLicence(`${stripped}.${signature}`, {}), null);
  assert.equal(
    readLicence(`${stripped}.${signature}`, {
      KIT_LICENCE_SECRET: LICENCE_SECRET,
    }),
    null,
  );
});

test("the kit's checkout session has one item at the code's price and no shipping", () => {
  const params = buildKitSessionParams(ORIGIN);
  assert.equal(params.get("mode"), "payment");
  assert.equal(
    params.get("line_items[0][price_data][unit_amount]"),
    String(KIT.price),
  );
  assert.equal(params.get("line_items[0][price_data][currency]"), "nzd");
  assert.equal(params.get("line_items[0][quantity]"), "1");
  assert.equal(params.get("line_items[1][quantity]"), null);
  assert.equal(params.get("metadata[kind]"), "digital");
  assert.equal(params.get("metadata[sku]"), KIT.id);
  assert.equal(
    params.get("success_url"),
    `${ORIGIN}/kit/thanks?session_id={CHECKOUT_SESSION_ID}`,
  );
  assert.equal(params.get("cancel_url"), `${ORIGIN}/kit`);
  assert.ok(![...params.keys()].some((key) => key.startsWith("shipping")));
});

test("Stripe decides whether a session is a paid, unrefunded kit purchase", async () => {
  const config = getStripeConfig({ STRIPE_SECRET_KEY: TEST_KEY });
  const ask = async (session: unknown) => {
    const stripe = fakeFetch(() => jsonReply(session));
    const result = await getKitPayment(SESSION, config, stripe.impl);
    assert.match(
      stripe.calls[0].url,
      new RegExp(`/v1/checkout/sessions/${SESSION}\\?expand`),
    );
    assert.equal(stripe.calls[0].init.method, "GET");
    return result;
  };
  assert.deepEqual(await ask(kitSession()), {
    paid: true,
    kit: true,
    refunded: false,
  });
  assert.equal(
    (await ask(kitSession({ payment_status: "unpaid" }))).paid,
    false,
  );
  assert.equal(
    (
      await ask(
        kitSession({ payment_intent: { latest_charge: { refunded: true } } }),
      )
    ).refunded,
    true,
  );
  // A tee order, or a session from the other mode, is not a kit purchase.
  assert.equal(
    (await ask(kitSession({ metadata: { kind: "physical" } }))).kit,
    false,
  );
  assert.equal((await ask(kitSession({ livemode: true }))).kit, false);
  await assert.rejects(
    getKitPayment("not-a-session", config, fakeFetch(() => jsonReply({})).impl),
  );
});

test("kit checkout is refused on the waitlist and never sells what it cannot deliver", async () => {
  await withEnv({ ...demoEnv, KIT_SALES: undefined }, async () => {
    const closed = await CHECKOUT(postJson("/api/checkout", { kit: true }));
    assert.equal(closed.status, 400);
    assert.match((await closed.json()).error, /not on sale yet/);
  });
  // Stripe mode with no licence secret: refuse before Stripe is ever called.
  const stripe = fakeFetch(() => jsonReply({}));
  await withEnv(
    { ...stripeEnv, KIT_LICENCE_SECRET: undefined, KIT_SALES: "open" },
    async () => {
      await withFetch(stripe.impl, async () => {
        const lines = await captureLogs(async () => {
          const response = await CHECKOUT(
            postJson("/api/checkout", { kit: true }),
          );
          assert.equal(response.status, 503);
        });
        assert.match(lines.join("\n"), /KIT_LICENCE_SECRET/);
      });
    },
  );
  assert.equal(stripe.calls.length, 0);
});

test("demo purchase works end to end with no keys: checkout, licence link, placeholder download", async () => {
  await withEnv({ ...demoEnv, KIT_SALES: "open" }, async () => {
    const response = await CHECKOUT(postJson("/api/checkout", { kit: true }));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, "demo");
    assert.match(body.reference, /^DEMO-[0-9A-F]{8}$/);
    assert.match(body.message, /No payment was taken/);

    const key = new URL(body.next, ORIGIN).searchParams.get("key")!;
    assert.deepEqual(await resolveThanks({ key }), {
      state: "ready",
      key,
      demo: true,
    });
    assert.deepEqual(await authoriseDownload(key), { ok: true, demo: true });

    const file = await DOWNLOAD(
      new Request(`${ORIGIN}/api/kit/download?key=${encodeURIComponent(key)}`),
    );
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), "application/zip");
    assert.match(
      file.headers.get("content-disposition")!,
      new RegExp(`${KIT.id}-demo\\.zip`),
    );
    const bytes = Buffer.from(await file.arrayBuffer());
    assert.equal(bytes.subarray(0, 2).toString("latin1"), "PK");
    assert.deepEqual(bytes, Buffer.from(DEMO_KIT_FILE.base64, "base64"));
  });
});

test("Stripe-mode kit checkout sends the buyer to Stripe at the code's price", async () => {
  const stripe = fakeFetch(() =>
    jsonReply({
      amount_total: KIT.price,
      currency: "nzd",
      url: "https://checkout.stripe.com/c/pay/cs_test_x",
    }),
  );
  await withEnv({ ...stripeEnv, KIT_SALES: "open" }, async () => {
    await withFetch(stripe.impl, async () => {
      const response = await CHECKOUT(
        postJson("/api/checkout", { kit: true, price: 1 }),
      );
      assert.deepEqual(await response.json(), {
        mode: "stripe",
        checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_x",
      });
    });
  });
  assert.equal(stripe.calls.length, 1);
  assert.equal(
    stripe.calls[0].url,
    "https://api.stripe.com/v1/checkout/sessions",
  );
  assert.match(
    String(stripe.calls[0].init.body),
    new RegExp(`unit_amount%5D=${KIT.price}`),
  );
});

test("after checkout the licence link appears only when Stripe says paid", async () => {
  const thanks = (
    session: unknown,
    env: Record<string, string | undefined> = stripeEnv,
  ) =>
    resolveThanks(
      { session_id: SESSION },
      env,
      fakeFetch(() => jsonReply(session)).impl,
    );

  const ready = await thanks(kitSession());
  assert.equal(ready.state, "ready");
  assert.ok(ready.state === "ready" && !ready.demo);
  assert.deepEqual(
    readLicence(ready.state === "ready" ? ready.key : "", stripeEnv),
    {
      session: SESSION,
      sku: KIT.id,
      demo: false,
    },
  );

  assert.deepEqual(await thanks(kitSession({ payment_status: "unpaid" })), {
    state: "unpaid",
  });
  assert.deepEqual(
    await thanks(kitSession({ metadata: { kind: "physical" } })),
    { state: "invalid" },
  );
  assert.deepEqual(
    await thanks(
      kitSession({ payment_intent: { latest_charge: { refunded: true } } }),
    ),
    { state: "invalid" },
  );
  // Stripe down, or no licence secret: nothing is granted, and the page says try again.
  assert.deepEqual(
    await resolveThanks(
      { session_id: SESSION },
      stripeEnv,
      fakeFetch(() => {
        throw new Error("down");
      }).impl,
    ),
    { state: "unavailable" },
  );
  assert.deepEqual(
    await thanks(kitSession(), { ...stripeEnv, KIT_LICENCE_SECRET: undefined }),
    { state: "unavailable" },
  );
  // A demo server never honours a session id, and a made-up id never reaches Stripe.
  assert.deepEqual(await thanks(kitSession(), demoEnv), { state: "invalid" });
  const stripe = fakeFetch(() => jsonReply(kitSession()));
  assert.deepEqual(
    await resolveThanks(
      { session_id: "cs_test_x'; drop" },
      stripeEnv,
      stripe.impl,
    ),
    { state: "invalid" },
  );
  assert.deepEqual(await resolveThanks({}, stripeEnv, stripe.impl), {
    state: "invalid",
  });
  assert.equal(stripe.calls.length, 0);
});

test("a real download is re-checked with Stripe every time and closes on refund", async () => {
  const key = mintLicence(
    { session: SESSION, sku: KIT.id, demo: false },
    stripeEnv,
  );
  const decide = (
    session: unknown,
    env: Record<string, string | undefined> = stripeEnv,
  ) => authoriseDownload(key, env, fakeFetch(() => jsonReply(session)).impl);

  assert.deepEqual(await decide(kitSession()), { ok: true, demo: false });
  const refunded = await decide(
    kitSession({ payment_intent: { latest_charge: { refunded: true } } }),
  );
  assert.ok(
    !refunded.ok &&
      refunded.status === 403 &&
      /refunded/.test(refunded.message),
  );
  const unpaid = await decide(kitSession({ payment_status: "unpaid" }));
  assert.ok(!unpaid.ok && unpaid.status === 403);

  // Stripe unreachable: "try again", never "yes".
  const down = await authoriseDownload(
    key,
    stripeEnv,
    fakeFetch(() => {
      throw new Error("down");
    }).impl,
  );
  assert.ok(
    !down.ok && down.status === 503 && /payment is safe/.test(down.message),
  );

  // A real key on a demo server is refused without asking anyone.
  const demoServer = await decide(kitSession(), {
    ...demoEnv,
    KIT_LICENCE_SECRET: LICENCE_SECRET,
  });
  assert.ok(!demoServer.ok && demoServer.status === 403);
  const junk = await authoriseDownload(
    "not.a-key",
    stripeEnv,
    fakeFetch(() => jsonReply({})).impl,
  );
  assert.ok(!junk.ok && junk.status === 403);
});

test("the download route passes the file on from private storage and keeps the storage token to itself", async () => {
  const key = mintLicence(
    { session: SESSION, sku: KIT.id, demo: false },
    stripeEnv,
  );
  const url = `${ORIGIN}/api/kit/download?key=${encodeURIComponent(key)}`;
  const net = fakeFetch((target) =>
    target.startsWith("https://api.stripe.com/")
      ? jsonReply(kitSession())
      : new Response("ZIPBYTES", { headers: { "content-length": "8" } }),
  );
  await withFetch(net.impl, async () => {
    // Paid, but no storage connected yet: an honest 503, not a broken file.
    await withEnv({ ...stripeEnv, KIT_FILE_URL: undefined }, async () => {
      const response = await DOWNLOAD(new Request(url));
      assert.equal(response.status, 503);
      assert.match((await response.json()).error, /purchase is confirmed/);
    });
    await withEnv(
      {
        ...stripeEnv,
        KIT_FILE_URL: "https://files.example/kits/unattended-kit-1.0.0.zip",
        KIT_FILE_TOKEN: "storage-token",
      },
      async () => {
        const response = await DOWNLOAD(new Request(url));
        assert.equal(response.status, 200);
        assert.equal(await response.text(), "ZIPBYTES");
        assert.match(
          response.headers.get("content-disposition")!,
          /unattended-kit-1\.0\.0\.zip/,
        );
        assert.equal(
          response.headers.get("cache-control"),
          "private, no-store",
        );
      },
    );
  });
  const storage = net.calls.filter((call) =>
    call.url.startsWith("https://files.example/"),
  );
  assert.equal(storage.length, 1);
  assert.equal(
    (storage[0].init.headers as Record<string, string>).Authorization,
    "Bearer storage-token",
  );
  for (const call of net.calls.filter((c) =>
    c.url.startsWith("https://api.stripe.com/"),
  ))
    assert.equal(
      (call.init.headers as Record<string, string>).Authorization,
      `Bearer ${TEST_KEY}`,
    );

  await withEnv(stripeEnv, async () => {
    const bad = await DOWNLOAD(
      new Request(`${ORIGIN}/api/kit/download?key=nope`),
    );
    assert.equal(bad.status, 403);
    const none = await DOWNLOAD(new Request(`${ORIGIN}/api/kit/download`));
    assert.equal(none.status, 403);
  });
  assert.equal(
    getKitFileConfig({ KIT_FILE_URL: "http://insecure.example/kit.zip" }),
    null,
  );
});

test("customer emails are off unless the owner switches each one on", () => {
  const ready = {
    RESEND_API_KEY: "re_" + "a".repeat(20),
    EMAIL_FROM: "Shop <hello@shop.test>",
  };
  assert.equal(getSendConfig("kit-delivery", ready), null);
  assert.equal(
    getSendConfig("kit-delivery", { ...ready, KIT_DELIVERY_EMAIL: "yes" }),
    null,
  );
  assert.equal(
    getSendConfig("shipping", { ...ready, KIT_DELIVERY_EMAIL: "true" }),
    null,
  );
  assert.deepEqual(
    getSendConfig("kit-delivery", { ...ready, KIT_DELIVERY_EMAIL: "true" }),
    {
      apiKey: ready.RESEND_API_KEY,
      from: ready.EMAIL_FROM,
    },
  );
  // Switched on but not set up: still nothing.
  assert.equal(
    getSendConfig("kit-delivery", { KIT_DELIVERY_EMAIL: "true" }),
    null,
  );
  assert.equal(
    getSendConfig("kit-delivery", {
      ...ready,
      EMAIL_FROM: "nonsense",
      KIT_DELIVERY_EMAIL: "true",
    }),
    null,
  );

  const delivery = kitDeliveryEmail(
    "buyer@example.com",
    "Unattended",
    "https://x.test/kit/download?key=abc",
  );
  assert.match(delivery.text, /https:\/\/x\.test\/kit\/download\?key=abc/);
  const shipped = shippingEmail("buyer@example.com", "Unattended", {
    url: "https://track.test/1",
    number: "NZ1",
    carrier: "NZ Post",
  });
  assert.match(shipped.text, /https:\/\/track\.test\/1/);
  assert.match(shipped.text, /NZ1 \(NZ Post\)/);
});

test("the webhook delivers the kit: link on the page by default, one email only when switched on", async () => {
  const secret = "whsec_kit_secret";
  const payload = JSON.stringify({
    id: "evt_kit_1",
    type: "checkout.session.completed",
    data: {
      object: {
        ...kitSession(),
        customer_details: {
          email: "Buyer@Example.com",
          name: "Private Person",
        },
      },
    },
  });
  const signed = () =>
    new Request(`${ORIGIN}/api/stripe/webhook`, {
      method: "POST",
      headers: {
        "stripe-signature": signWebhookPayload(
          payload,
          secret,
          Math.floor(Date.now() / 1000),
        ),
      },
      body: payload,
    });
  const mail = fakeFetch(() => jsonReply({ id: "email_1" }));

  await withFetch(mail.impl, async () => {
    // Default: nothing is sent.
    await withEnv(
      {
        ...stripeEnv,
        STRIPE_WEBHOOK_SECRET: secret,
        KIT_DELIVERY_EMAIL: undefined,
      },
      async () => {
        const lines = await captureLogs(async () => {
          assert.equal((await WEBHOOK(signed())).status, 200);
        });
        assert.equal(mail.calls.length, 0);
        assert.match(lines.join("\n"), /\[delivery\].*link-on-page/);
        assert.doesNotMatch(lines.join("\n"), /example\.com|Private Person/i);
      },
    );
    // Switched on: exactly one email, to the buyer, with the licence link and a repeat-safe key.
    await withEnv(
      {
        ...stripeEnv,
        STRIPE_WEBHOOK_SECRET: secret,
        KIT_DELIVERY_EMAIL: "true",
        RESEND_API_KEY: "re_" + "a".repeat(20),
        EMAIL_FROM: "Test Shop <hello@shop.test>",
        NEXT_PUBLIC_SITE_URL: ORIGIN,
      },
      async () => {
        const lines = await captureLogs(async () => {
          assert.equal((await WEBHOOK(signed())).status, 200);
        });
        assert.match(lines.join("\n"), /\[delivery\].*emailed/);
        assert.doesNotMatch(lines.join("\n"), /example\.com/i);
      },
    );
  });
  assert.equal(mail.calls.length, 1);
  assert.equal(mail.calls[0].url, "https://api.resend.com/emails");
  const headers = mail.calls[0].init.headers as Record<string, string>;
  assert.equal(headers["Idempotency-Key"], `kit-delivery/${SESSION}`);
  const sent = JSON.parse(String(mail.calls[0].init.body));
  assert.deepEqual(sent.to, ["buyer@example.com"]);
  const link = /https:\/\/unattended\.test\/kit\/download\?key=(\S+)/.exec(
    sent.text,
  );
  assert.ok(link);
  assert.deepEqual(readLicence(decodeURIComponent(link[1]), stripeEnv), {
    session: SESSION,
    sku: KIT.id,
    demo: false,
  });

  // If the email service fails, the webhook answers 500 so Stripe tries again.
  const broken = fakeFetch(() => new Response("no", { status: 500 }));
  await assert.rejects(
    deliverKit(
      { ...kitSession(), customer_details: { email: "buyer@example.com" } },
      {
        ...stripeEnv,
        KIT_DELIVERY_EMAIL: "true",
        RESEND_API_KEY: "re_" + "a".repeat(20),
        EMAIL_FROM: "hello@shop.test",
      },
      broken.impl,
    ),
  );
});

test("the health report says what is connected and never includes a value", async () => {
  await withEnv(
    { ...demoEnv, KIT_SALES: undefined, HOLDING_PAGE: undefined },
    async () => {
      const body = await (await HEALTH()).json();
      assert.equal(body.ok, true);
      assert.equal(body.mode, "demo");
      assert.equal(body.kitSales, "waitlist");
      assert.equal(body.connections.stripeKey, false);
      assert.equal(body.emails.kitDelivery, false);
    },
  );
  const env = {
    STRIPE_SECRET_KEY: TEST_KEY,
    STRIPE_WEBHOOK_SECRET: "whsec_supersecret",
    KIT_LICENCE_SECRET: LICENCE_SECRET,
    PRINTFUL_API_TOKEN: "printful-token-value",
  };
  const report = healthReport(env);
  assert.equal(report.mode, "test");
  assert.deepEqual(
    [
      report.connections.stripeKey,
      report.connections.stripeWebhook,
      report.connections.licenceSecret,
      report.connections.printful,
    ],
    [true, true, true, true],
  );
  const text = JSON.stringify(report);
  for (const value of Object.values(env)) assert.ok(!text.includes(value));
  assert.equal(
    healthReport({ STRIPE_SECRET_KEY: "sk_live_" + "b".repeat(24) }).mode,
    "misconfigured",
  );
});

test("a renamed setting is read under its new name first, and still under its old one", async () => {
  const { setting, RENAMED } = await import("../src/lib/setting");
  const { kitSales } = await import("../src/lib/kit");
  const { licenceReady } = await import("../src/lib/licence");
  const { getSendConfig } = await import("../src/lib/email");
  for (const [current, older] of Object.entries(RENAMED)) {
    const name = current as keyof typeof RENAMED;
    assert.equal(setting({ [older]: "old" }, name), "old");
    assert.equal(setting({ [current]: "new", [older]: "old" }, name), "new");
    assert.equal(setting({ [current]: "  ", [older]: "old" }, name), "old");
    assert.equal(setting({}, name), undefined);
  }
  // The sale switch opens only on exactly "open", whichever name carries it.
  assert.equal(kitSales({ KIT_SALES: "open" }), "open");
  assert.equal(kitSales({ DIGITAL_SALES: "open" }), "open");
  assert.equal(
    kitSales({ DIGITAL_SALES: "closed", KIT_SALES: "open" }),
    "waitlist",
  );
  assert.equal(kitSales({ DIGITAL_SALES: "OPEN" }), "waitlist");
  assert.equal(kitSales({}), "waitlist");
  assert.equal(licenceReady({ DIGITAL_LICENCE_SECRET: "x".repeat(32) }), true);
  assert.equal(licenceReady({ DIGITAL_LICENCE_SECRET: "short" }), false);
  // The delivery email stays off unless its switch is exactly "true".
  const mail = {
    RESEND_API_KEY: "re_" + "k".repeat(24),
    EMAIL_FROM: "Shop <hello@example.com>",
  };
  assert.equal(getSendConfig("kit-delivery", mail), null);
  assert.equal(
    getSendConfig("kit-delivery", { ...mail, DIGITAL_DELIVERY_EMAIL: "yes" }),
    null,
  );
  assert.ok(
    getSendConfig("kit-delivery", { ...mail, DIGITAL_DELIVERY_EMAIL: "true" }),
  );
  assert.ok(
    getSendConfig("kit-delivery", { ...mail, KIT_DELIVERY_EMAIL: "true" }),
  );
});
