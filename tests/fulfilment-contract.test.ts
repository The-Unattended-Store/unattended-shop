import test from "node:test";
import assert from "node:assert/strict";
import {
  PROVIDERS,
  getSupplier,
  isProvider,
  type ProviderName,
} from "../src/lib/fulfilment";
import { readManualOrder } from "../src/lib/fulfilment/providers/manual";
import { templateSupplier } from "../src/lib/fulfilment/providers/_template";
import {
  externalIdFor,
  handOffOrder,
  type VariantMap,
} from "../src/lib/handoff";
import { runSweep } from "../src/lib/sweep";
import { fakeFetch, jsonReply, TEST_KEY } from "./helpers";

/**
 * The contract every supplier keeps. Each test below runs once for each
 * provider, through the real hand-off, against stand-in replies. A new
 * provider is added to `SUPPLIERS` with its own stand-in and must pass them
 * all unchanged.
 *
 * A stand-in for a supplier this copy of the kit does not hold (Printful, in
 * the free core) is left out: its tests run where the supplier is.
 */
const SESSION = "cs_test_" + "c".repeat(30);
const INTENT = "pi_contract123";
const NOW = new Date("2026-11-20T00:00:00Z");
const map = {
  "sample-tee": { sizes: { M: { sync_variant_id: 7001 } } },
} as VariantMap;

type Line = { productId: string; size: string; quantity: number };
type Setup = {
  session?: Record<string, unknown>;
  lines?: Line[];
  /** Orders the supplier already has from the last day, to test the daily limit. */
  earlier?: number;
};

const session = (over: Record<string, unknown> = {}) => ({
  id: SESSION,
  payment_status: "paid",
  livemode: false,
  created: Math.floor(NOW.getTime() / 1000) - 600,
  amount_total: 8000,
  currency: "nzd",
  payment_intent: INTENT,
  metadata: { kind: "physical" },
  customer_details: { email: "buyer@example.com" },
  collected_information: {
    shipping_details: {
      name: "Private Person",
      address: {
        line1: "1 Sample Street",
        city: "Sampletown",
        postal_code: "1000",
        country: "NZ",
      },
    },
  },
  ...over,
});

/** The payment service and both suppliers, as stand-ins that remember what was created. */
function world(setup: Setup = {}) {
  const paid = setup.session ?? session();
  const lines = setup.lines ?? [
    { productId: "sample-tee", size: "M", quantity: 1 },
  ];
  const stamp = Math.floor(NOW.getTime() / 1000) - 60;
  const printfulOrders: Record<string, unknown>[] = Array.from(
    { length: setup.earlier ?? 0 },
    (_, index) => ({
      id: 100 + index,
      external_id: `earlier-${index}`,
      status: "draft",
      created: stamp,
      costs: { total: "10.00", currency: "NZD" },
      shipments: [],
    }),
  );
  const intents = new Map<string, Record<string, unknown>>();
  intents.set(INTENT, { id: INTENT, created: stamp, metadata: {} });
  for (let index = 0; index < (setup.earlier ?? 0); index += 1)
    intents.set(`pi_earlier${index}`, {
      id: `pi_earlier${index}`,
      created: stamp,
      metadata: {
        fulfilment_ref: `earlier-${index}`,
        fulfilment_status: "to-pack",
      },
    });
  const net = fakeFetch((url, init) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    if (u.host === "api.stripe.com") {
      if (u.pathname.endsWith("/line_items"))
        return jsonReply({
          data: lines.map((line) => ({
            quantity: line.quantity,
            price: {
              product: {
                metadata: { product_id: line.productId, size: line.size },
              },
            },
          })),
        });
      if (u.pathname === "/v1/payment_intents/search")
        return jsonReply({
          data: [...intents.values()].filter(
            (intent) =>
              (intent.metadata as Record<string, unknown>).fulfilment_ref,
          ),
        });
      if (u.pathname.startsWith("/v1/payment_intents/")) {
        const intent = intents.get(u.pathname.split("/")[3]);
        if (!intent) return jsonReply({ error: {} }, 404);
        if (method === "POST")
          for (const [key, value] of new URLSearchParams(String(init.body))) {
            const name = /^metadata\[(.+)\]$/.exec(key)?.[1];
            if (name)
              (intent.metadata as Record<string, unknown>)[name] = value;
          }
        return jsonReply(intent);
      }
      if (u.pathname === "/v1/checkout/sessions")
        return jsonReply({ data: [paid] });
      if (u.pathname.startsWith("/v1/checkout/sessions/"))
        return jsonReply(paid);
    }
    if (u.host === "api.printful.com") {
      if (method === "GET" && u.pathname.startsWith("/orders/@")) {
        const found = printfulOrders.find(
          (order) => order.external_id === u.pathname.slice("/orders/@".length),
        );
        return found
          ? jsonReply({ code: 200, result: found })
          : jsonReply({ code: 404 }, 404);
      }
      if (method === "GET" && u.pathname === "/orders")
        return jsonReply({ code: 200, result: printfulOrders });
      if (method === "POST" && u.pathname === "/orders/estimate-costs")
        return jsonReply({
          code: 200,
          result: { costs: { total: "30.00", currency: "NZD" } },
        });
      if (method === "POST" && u.pathname === "/orders") {
        const body = JSON.parse(String(init.body));
        if (printfulOrders.some((o) => o.external_id === body.external_id))
          return jsonReply({ code: 400 }, 400);
        const order = {
          id: 5000 + printfulOrders.length,
          external_id: body.external_id,
          status: "draft",
          created: Math.floor(NOW.getTime() / 1000),
          costs: { total: "30.00", currency: "NZD" },
          shipments: [],
        };
        printfulOrders.push(order);
        return jsonReply({ code: 200, result: order });
      }
    }
    return jsonReply({ error: "unexpected" }, 418);
  });
  return { ...net, intents, printfulOrders };
}

type Stand = {
  provider: ProviderName;
  /** The product table, for a supplier that reads one. */
  map?: VariantMap;
  /** Settings with the supplier connected. */
  env: Record<string, string | undefined>;
  /** How many orders the stand-in supplier now holds for our reference. */
  held: (w: ReturnType<typeof world>) => number;
};

const PRINTFUL: Stand = {
  provider: "printful" as ProviderName,
  map,
  env: {
    STRIPE_SECRET_KEY: TEST_KEY,
    PRINTFUL_API_TOKEN: "pf_" + "p".repeat(30),
  },
  held: (w) =>
    w.printfulOrders.filter((o) => o.external_id === externalIdFor(SESSION))
      .length,
};
const MANUAL: Stand = {
  provider: "manual",
  env: { STRIPE_SECRET_KEY: TEST_KEY },
  held: (w) =>
    [...w.intents.values()].filter(
      (intent) =>
        (intent.metadata as Record<string, unknown>).fulfilment_ref ===
        externalIdFor(SESSION),
    ).length,
};
/** Whether this copy of the kit holds Printful. tests/paid-kit.test.ts checks that the paid kit does. */
const hasPrintful = isProvider(PRINTFUL.provider);
const SUPPLIERS: Stand[] = hasPrintful ? [PRINTFUL, MANUAL] : [MANUAL];

test("every provider in the shop has a stand-in here", () => {
  assert.deepEqual(
    SUPPLIERS.map((s) => s.provider).sort(),
    Object.keys(PROVIDERS).sort(),
  );
});

for (const stand of SUPPLIERS) {
  const name = stand.provider;
  const hand = (w: ReturnType<typeof world>, env = stand.env) =>
    handOffOrder(SESSION, {
      env,
      fetchImpl: w.impl,
      provider: name,
      map: stand.map,
      now: NOW,
    });

  test(`${name}: with no connection nothing is attempted`, async () => {
    const w = world();
    assert.deepEqual(await hand(w, {}), { state: "not-configured" });
    assert.equal(w.calls.length, 0);
  });

  test(`${name}: has no way to confirm, pay for or cancel an order`, () => {
    const w = world();
    const supplier = getSupplier(stand.env, w.impl, name);
    assert.ok(supplier);
    assert.deepEqual(Object.keys(supplier).sort(), [
      "charges",
      "createDraft",
      "estimate",
      "find",
      "get",
      "label",
      "list",
      "match",
      "name",
      "needsPayment",
      "noteKey",
    ]);
  });

  test(`${name}: a paid order becomes one unconfirmed order`, async () => {
    const w = world();
    const result = await hand(w);
    assert.equal(result.state, "drafted");
    assert.equal(stand.held(w), 1);
    // Nothing was confirmed, paid for, cancelled or refunded on the way.
    for (const call of w.calls)
      assert.doesNotMatch(call.url, /confirm|cancel|refund|capture|\/pay\b/);
    const sweep = await runSweep({
      env: stand.env,
      fetchImpl: w.impl,
      provider: name,
      map: stand.map,
      now: NOW,
    });
    assert.equal(sweep.configured, true);
    assert.equal(sweep.toConfirm, 1);
    assert.equal(sweep.handedOff, 0);
  });

  test(`${name}: one payment never becomes two orders`, async () => {
    const w = world();
    assert.equal((await hand(w)).state, "drafted");
    assert.equal((await hand(w)).state, "exists");
    assert.equal((await hand(w)).state, "exists");
    assert.equal(stand.held(w), 1);
  });

  test(`${name}: an unpaid or digital payment creates nothing`, async () => {
    for (const over of [
      { payment_status: "unpaid" },
      { metadata: { kind: "digital" } },
      { livemode: true },
    ]) {
      const w = world({ session: session(over) });
      assert.equal((await hand(w)).state, "skipped");
      assert.equal(stand.held(w), 0);
    }
  });

  test(`${name}: a line with no quantity is held, never guessed`, async () => {
    const w = world({
      lines: [{ productId: "sample-tee", size: "M", quantity: 0 }],
    });
    assert.equal((await hand(w)).state, "held");
    assert.equal(stand.held(w), 0);
  });

  test(`${name}: the limits are checked above the provider`, async () => {
    const big = world({
      lines: [{ productId: "sample-tee", size: "M", quantity: 7 }],
    });
    const over = await hand(big);
    assert.equal(over.state, "drafted");
    assert.ok(
      over.state === "drafted" &&
        over.flags.includes("7 items, over the limit of 6"),
    );
    const busy = world({ earlier: 10 });
    const eleventh = await hand(busy);
    assert.ok(
      eleventh.state === "drafted" &&
        eleventh.flags.includes("over the daily limit on orders"),
    );
    // A tighter setting is honoured under its new name and its old one.
    for (const key of ["HANDOFF_MAX_ITEMS", "PRINTFUL_MAX_ITEMS"]) {
      const w = world({
        lines: [{ productId: "sample-tee", size: "M", quantity: 2 }],
      });
      const result = await hand(w, { ...stand.env, [key]: "1" });
      assert.ok(
        result.state === "drafted" &&
          result.flags.includes("2 items, over the limit of 1"),
        key,
      );
    }
  });
}

if (hasPrintful)
  test("printful: the cost limits still apply", async () => {
    const w = world();
    const result = await handOffOrder(SESSION, {
      env: { ...PRINTFUL.env, HANDOFF_MAX_COST_CENTS: "2000" },
      fetchImpl: w.impl,
      provider: PRINTFUL.provider,
      map,
      now: NOW,
    });
    assert.ok(
      result.state === "drafted" &&
        result.cost === 3000 &&
        result.flags.includes("cost is over the per-order limit"),
    );
  });

test("manual: the list is a note on the payment, and nothing is charged", async () => {
  const w = world();
  const result = await handOffOrder(SESSION, {
    env: MANUAL.env,
    fetchImpl: w.impl,
    provider: "manual",
    now: NOW,
  });
  assert.deepEqual(result, {
    state: "drafted",
    order: INTENT,
    cost: null,
    flags: [],
  });
  assert.deepEqual(w.intents.get(INTENT)!.metadata, {
    fulfilment_ref: externalIdFor(SESSION),
    fulfilment_status: "to-pack",
    fulfilment_items: "1",
  });
  // The address never leaves the payment service.
  for (const call of w.calls)
    assert.doesNotMatch(String(call.init.body ?? ""), /Sample Street|Private/);
});

test("manual: an order the owner marked posted reads as fulfilled, with its tracking", () => {
  const waiting = readManualOrder({
    id: "pi_abc",
    created: 10,
    metadata: { fulfilment_ref: "ref", fulfilment_status: "to-pack" },
  });
  assert.equal(waiting?.status, "draft");
  assert.deepEqual(waiting?.shipments, []);
  const posted = readManualOrder({
    id: "pi_abc",
    created: 10,
    metadata: {
      fulfilment_ref: "ref",
      fulfilment_status: "posted",
      tracking_number: "NZ123",
      carrier: "NZ Post",
    },
  });
  assert.equal(posted?.status, "fulfilled");
  assert.equal(posted?.shipments[0].trackingNumber, "NZ123");
  // A payment that was never on the list is not an order.
  assert.equal(readManualOrder({ id: "pi_abc", metadata: {} }), null);
});

test("manual: without payments connected there is no list", () => {
  const w = world();
  assert.equal(getSupplier({}, w.impl, "manual"), null);
  assert.equal(
    getSupplier(
      { STRIPE_SECRET_KEY: TEST_KEY, COMMERCE_MODE: "demo" },
      w.impl,
      "manual",
    ),
    null,
  );
});

test("the template is not connected until someone writes it", () => {
  const w = world();
  assert.equal(templateSupplier({}, w.impl), null);
  assert.ok(!("template" in PROVIDERS));
});

test("manual: an order nothing was charged for is held with the reason, not lost", async () => {
  // A discount made it free, so there is no payment to keep the note on.
  const w = world({
    session: session({ payment_intent: null, amount_total: 0 }),
  });
  const result = await handOffOrder(SESSION, {
    env: MANUAL.env,
    fetchImpl: w.impl,
    provider: "manual",
    now: NOW,
  });
  assert.ok(
    result.state === "held" &&
      /nothing was charged for this order/.test(result.reason),
  );
  // Printful has its own record, so the same order goes through.
  if (!hasPrintful) return;
  const p = world({
    session: session({ payment_intent: null, amount_total: 0 }),
  });
  const printed = await handOffOrder(SESSION, {
    env: PRINTFUL.env,
    fetchImpl: p.impl,
    provider: PRINTFUL.provider,
    map,
    now: NOW,
  });
  assert.equal(printed.state, "drafted");
});

test("manual: the list reads the last two weeks, every page, newest first", async () => {
  const pages: Record<string, unknown>[][] = [
    [
      {
        id: "pi_a",
        created: 100,
        metadata: { fulfilment_ref: "a", fulfilment_status: "to-pack" },
      },
      { id: "pi_notlisted", created: 150, metadata: {} },
    ],
    [
      {
        id: "pi_b",
        created: 300,
        metadata: { fulfilment_ref: "b", fulfilment_status: "posted" },
      },
    ],
  ];
  const net = fakeFetch((url) => {
    const u = new URL(url);
    const second = u.searchParams.get("page") === "next-1";
    return jsonReply({
      data: pages[second ? 1 : 0],
      has_more: !second,
      next_page: second ? null : "next-1",
    });
  });
  const supplier = getSupplier(MANUAL.env, net.impl, "manual")!;
  const orders = await supplier.list();
  assert.deepEqual(
    orders.map((o) => [o.id, o.status]),
    [
      ["pi_b", "fulfilled"],
      ["pi_a", "draft"],
    ],
  );
  assert.equal(net.calls.length, 2);
  const query = new URL(net.calls[0].url).searchParams.get("query") ?? "";
  assert.match(query, /^-metadata\['fulfilment_ref'\]:null AND created>\d+$/);
  // Too many to read is an error to try again on, never a short count.
  const endless = fakeFetch(() =>
    jsonReply({ data: [], has_more: true, next_page: "more" }),
  );
  await assert.rejects(
    getSupplier(MANUAL.env, endless.impl, "manual")!.list(),
    /too many orders/,
  );
});
