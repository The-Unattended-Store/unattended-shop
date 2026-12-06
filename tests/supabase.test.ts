import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { POST as STRIPE_WEBHOOK } from "../src/app/api/stripe/webhook/route";
import { syncOrders } from "../harness/tools/sync-orders";
import { loadHarness, renderPrompt } from "../harness/lib/job";
import { isProvider } from "../src/lib/fulfilment";
import type { SupplierOrder } from "../src/lib/fulfilment/types";
import { externalIdFor } from "../src/lib/handoff";
import { healthReport } from "../src/lib/health";
import { KIT } from "../src/lib/kit";
import { copyOrder } from "../src/lib/order-copy";
import { signWebhookPayload } from "../src/lib/stripe";
import { noteOrderEvent } from "../src/lib/sweep";
import {
  getSupabaseConfig,
  orderRow,
  recordOrder,
  recordProgress,
  recordRefund,
  statusFromPrinter,
} from "../src/lib/supabase";
import {
  captureLogs,
  fakeFetch,
  jsonReply,
  ORIGIN,
  TEST_KEY,
  withEnv,
  withFetch,
  testHarness,
} from "./helpers";

const MIGRATIONS = readdirSync("supabase/migrations")
  .sort()
  .map((file) => readFileSync(`supabase/migrations/${file}`, "utf8"));

/** A real Postgres in memory, with the roles Supabase provides, and the migrations applied. */
async function database() {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  `);
  for (const sql of MIGRATIONS) await db.exec(sql);
  const as = async <T>(role: string, run: () => Promise<T>): Promise<T> => {
    await db.exec(`set role ${role}`);
    try {
      return await run();
    } finally {
      await db.exec("reset role");
    }
  };
  const rows = async (sql: string) =>
    (await db.query<Record<string, unknown>>(sql)).rows;
  return { db, as, rows };
}
type Db = Awaited<ReturnType<typeof database>>;

const URL_ = "https://shopdb.supabase.co";
const env = {
  SUPABASE_URL: URL_,
  SUPABASE_SECRET_KEY: "sb_secret_for_tests",
  STRIPE_SECRET_KEY: TEST_KEY,
};
const CASTS: Record<string, Record<string, string>> = {
  record_order: { p_order: "jsonb", p_force: "boolean" },
  set_order_progress: {
    p_printful_external_id: "text",
    p_printful_order_id: "bigint",
    p_status: "text",
    p_tracking_url: "text",
  },
  set_order_refunded: { p_stripe_payment_intent: "text" },
};

/** The database's web address, answered by the real functions as the shop server's role. */
function supabaseReply(world: Db, sent: unknown[] = []) {
  return async (url: string, init: RequestInit): Promise<Response | null> => {
    if (!url.startsWith(`${URL_}/rest/v1/rpc/`)) return null;
    const name = url.split("/").pop()!;
    const headers = init.headers as Record<string, string>;
    assert.equal(headers.apikey, env.SUPABASE_SECRET_KEY);
    assert.equal(headers.Authorization, `Bearer ${env.SUPABASE_SECRET_KEY}`);
    const args = JSON.parse(String(init.body)) as Record<string, unknown>;
    sent.push(args);
    const keys = Object.keys(args);
    await world.as("service_role", () =>
      world.db.query(
        `select public.${name}(${keys.map((key, n) => `${key} => $${n + 1}::${CASTS[name][key]}`).join(", ")})`,
        keys.map((key) =>
          CASTS[name][key] === "jsonb" ? JSON.stringify(args[key]) : args[key],
        ),
      ),
    );
    return jsonReply("ok");
  };
}

const SESSION = "cs_test_" + "a".repeat(40) + "Ab12Cd34";
const session = (extra: Record<string, unknown> = {}) => ({
  id: SESSION,
  status: "complete",
  payment_status: "paid",
  created: 1_795_000_000,
  amount_total: 8000,
  currency: "nzd",
  livemode: false,
  payment_intent: "pi_test123",
  metadata: { kind: "physical", pack_list: "1x sample-tee M" },
  customer_details: {
    email: "Pat@Example.com",
    name: "Pat Sample",
    phone: "+64 21 000 000",
    address: {
      line1: "1 Secret Street",
      city: "Hamilton",
      postal_code: "3200",
    },
  },
  shipping_details: {
    name: "Pat Sample",
    address: { line1: "1 Secret Street", city: "Hamilton" },
  },
  ...extra,
});
const LINES = [{ productId: "sample-tee", size: "M", quantity: 1 }];
// An order as a supplier reports it. tests/supabase-paid.test.ts runs the same
// cases with one read from a Printful reply.
const printerOrder = (status: string, tracking?: string): SupplierOrder => ({
  id: 77,
  externalId: externalIdFor(SESSION),
  status,
  created: 1,
  costTotal: null,
  currency: null,
  shipments: tracking
    ? [{ id: "1", carrier: null, trackingNumber: null, trackingUrl: tracking }]
    : [],
});

test("the database is used only when its address and key are both set", () => {
  assert.equal(getSupabaseConfig({}), null);
  assert.equal(getSupabaseConfig({ SUPABASE_URL: URL_ }), null);
  assert.equal(getSupabaseConfig({ SUPABASE_SECRET_KEY: "k" }), null);
  for (const bad of [
    "http://shopdb.supabase.co",
    "https://evil.example",
    "shopdb",
  ])
    assert.equal(
      getSupabaseConfig({ SUPABASE_URL: bad, SUPABASE_SECRET_KEY: "k" }),
      null,
    );
  assert.deepEqual(getSupabaseConfig({ ...env, SUPABASE_URL: `${URL_}/` }), {
    url: URL_,
    key: env.SUPABASE_SECRET_KEY,
  });
  // The older name for the key still works. The public key is never read.
  assert.ok(
    getSupabaseConfig({ SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: "k" }),
  );
  assert.equal(
    getSupabaseConfig({ SUPABASE_URL: URL_, SUPABASE_ANON_KEY: "k" }),
    null,
  );
  assert.equal(healthReport({}).connections.supabase, false);
  assert.equal(healthReport(env).connections.supabase, true);
  assert.doesNotMatch(JSON.stringify(healthReport(env)), /sb_secret/);
});

test("an order's row holds what was bought and who by, and never where it is going", () => {
  const row = orderRow(session(), LINES, { status: "with_printer" })!;
  assert.deepEqual(row, {
    reference: "Ab12Cd34",
    customer_email: "pat@example.com",
    customer_name: "Pat Sample",
    kind: "tees",
    items: [{ design: "sample-tee", size: "M", quantity: 1 }],
    amount_total: 8000,
    currency: "nzd",
    status: "with_printer",
    stripe_session_id: SESSION,
    stripe_payment_intent: "pi_test123",
    livemode: false,
    printful_external_id: externalIdFor(SESSION),
    printful_order_id: null,
    tracking_url: null,
    ordered_at: new Date(1_795_000_000 * 1000).toISOString(),
  });
  assert.doesNotMatch(
    JSON.stringify(row),
    /Secret|Hamilton|3200|\+64|phone|address/,
  );
  // Not paid, no email, or not a checkout session: no row.
  assert.equal(orderRow(session({ payment_status: "unpaid" }), LINES), null);
  assert.equal(orderRow(session({ customer_details: {} }), LINES), null);
  assert.equal(orderRow(session({ id: "pi_123" }), LINES), null);
  // The kit has one item and nothing at the printer.
  const kit = orderRow(session({ metadata: { kind: "digital" } }), [])!;
  assert.deepEqual(
    [kit.kind, kit.items.length, kit.printful_external_id, kit.status],
    ["kit", 1, null, "paid"],
  );
  // Refunded at Stripe wins over anything the printer says.
  assert.equal(
    orderRow(
      session({
        payment_intent: { id: "pi_x", latest_charge: { refunded: true } },
      }),
      LINES,
      {
        printer: printerOrder("fulfilled"),
      },
    )!.status,
    "refunded",
  );
  assert.equal(statusFromPrinter(printerOrder("draft")), "with_printer");
  assert.equal(statusFromPrinter(printerOrder("fulfilled")), "shipped");
  assert.equal(statusFromPrinter(printerOrder("partial")), "with_printer");
  assert.equal(
    statusFromPrinter(printerOrder("partial", "https://t.example/1")),
    "shipped",
  );
  for (const status of ["failed", "canceled", "onhold", "something-new"])
    assert.equal(statusFromPrinter(printerOrder(status)), "held");
});

test("writing the same order again changes nothing, and the customer's count stays right", async () => {
  const world = await database();
  const sent: unknown[] = [];
  const reply = supabaseReply(world, sent);
  const net = fakeFetch(async (url, init) => (await reply(url, init))!);
  const deps = { env, fetchImpl: net.impl };
  const row = orderRow(session(), LINES, { status: "with_printer" })!;
  for (let n = 0; n < 3; n += 1)
    assert.deepEqual(await recordOrder(row, deps), { state: "written" });
  assert.deepEqual(
    await world.rows("select email, name, order_count from customers"),
    [{ email: "pat@example.com", name: "Pat Sample", order_count: 1 }],
  );
  const [first] = await world.rows("select * from orders");
  assert.equal(first.reference, "Ab12Cd34");
  assert.deepEqual(first.items, [
    { design: "sample-tee", size: "M", quantity: 1 },
  ]);
  // Written together. Compared loosely: the two clocks can land either side
  // of a second.
  assert.ok(
    Math.abs(
      (first.created_at as Date).getTime() -
        (first.updated_at as Date).getTime(),
    ) < 2000,
  );

  // A second order by the same person, a day later.
  const second = "cs_test_" + "b".repeat(40) + "Zz99Yy88";
  await recordOrder(
    orderRow(session({ id: second, created: 1_795_086_400 }), LINES)!,
    deps,
  );
  const [customer] = await world.rows(
    "select order_count, first_order_at from customers",
  );
  assert.equal(customer.order_count, 2);
  assert.equal(
    (customer.first_order_at as Date).toISOString(),
    new Date(1_795_000_000 * 1000).toISOString(),
  );

  // The printer ships it; a late repeat of the payment event does not undo that.
  assert.deepEqual(
    await recordProgress(
      printerOrder("fulfilled", "https://track.example/p/1"),
      deps,
    ),
    { state: "written" },
  );
  await recordOrder(orderRow(session(), LINES, { status: "paid" })!, deps);
  await recordProgress(printerOrder("inprocess"), deps);
  let [order] = await world.rows(
    "select status, tracking_url, printful_order_id from orders where reference = 'Ab12Cd34'",
  );
  assert.deepEqual(order, {
    status: "shipped",
    tracking_url: "https://track.example/p/1",
    printful_order_id: 77,
  });
  // A refund sticks, twice over.
  assert.deepEqual(await recordRefund("pi_test123", deps), {
    state: "written",
  });
  await recordRefund("pi_test123", deps);
  await recordProgress(printerOrder("fulfilled"), deps);
  [order] = await world.rows(
    "select status from orders where reference = 'Ab12Cd34'",
  );
  assert.equal(order.status, "refunded");
  // Only a full re-read (the backfill) may correct a later status.
  await recordOrder(orderRow(session(), LINES, { status: "with_printer" })!, {
    ...deps,
    force: true,
  });
  [order] = await world.rows(
    "select status from orders where reference = 'Ab12Cd34'",
  );
  assert.equal(order.status, "with_printer");
  // A different payment that happened to share a reference never overwrites.
  const clash = "cs_test_" + "c".repeat(40) + "Ab12Cd34";
  await recordOrder(
    orderRow(session({ id: clash, amount_total: 1 }), LINES)!,
    deps,
  );
  [order] = await world.rows(
    "select stripe_session_id, amount_total from orders where reference = 'Ab12Cd34'",
  );
  assert.deepEqual(order, { stripe_session_id: SESSION, amount_total: 8000 });
  // Nothing sent to the database carried an address or a phone number.
  assert.doesNotMatch(JSON.stringify(sent), /Secret|Hamilton|\+64|recipient/);
  // Things that are not ours to write are skipped without a call.
  const before = net.calls.length;
  assert.equal((await recordOrder(null, deps)).state, "skipped");
  assert.equal((await recordRefund("not-a-payment", deps)).state, "skipped");
  assert.equal(
    (await recordProgress({ ...printerOrder("draft"), externalId: null }, deps))
      .state,
    "skipped",
  );
  assert.equal(net.calls.length, before);
});

test("the tables are closed to the public keys, and the email agent can only do its own job", async () => {
  const world = await database();
  await world.as("service_role", () =>
    world.db.query("select public.record_order($1::jsonb)", [
      JSON.stringify(orderRow(session(), LINES)),
    ]),
  );
  const denied = async (role: string, sql: string) =>
    assert.rejects(
      world.as(role, () => world.db.query(sql)),
      /permission denied/,
      `${role}: ${sql}`,
    );
  for (const role of ["anon", "authenticated"]) {
    for (const table of ["customers", "orders", "support_cases"]) {
      await denied(role, `select * from public.${table}`);
      await denied(role, `delete from public.${table}`);
    }
    await denied(
      role,
      "insert into public.support_cases (customer_email, category, summary) values ('a@b.co', 'other', 'x')",
    );
    await denied(role, "select public.record_order('{}'::jsonb)");
    await denied(role, "select public.set_order_refunded('pi_test123')");
  }
  // Row level security is on for all three.
  assert.deepEqual(
    await world.rows(
      "select relname, relrowsecurity from pg_class where relname in ('customers','orders','support_cases') order by relname",
    ),
    [
      { relname: "customers", relrowsecurity: true },
      { relname: "orders", relrowsecurity: true },
      { relname: "support_cases", relrowsecurity: true },
    ],
  );
  // The email agent reads customers and orders...
  const read = await world.as("email_agent", async () => [
    (await world.db.query("select email from public.customers")).rows.length,
    (await world.db.query("select reference, status from public.orders")).rows
      .length,
  ]);
  assert.deepEqual(read, [1, 1]);
  // ...and can change neither, nor call the shop's own functions.
  for (const sql of [
    "update public.orders set status = 'refunded'",
    "update public.customers set name = 'x'",
    "insert into public.customers (email) values ('new@example.com')",
    "delete from public.orders",
    "delete from public.customers",
    "truncate public.orders cascade",
    "select public.record_order('{}'::jsonb)",
    "select public.set_order_progress('x', 1, 'shipped', null)",
    "select public.set_order_refunded('pi_test123')",
  ])
    await denied("email_agent", sql);
  // It writes support cases, and updates them, but never deletes one.
  await world.as("email_agent", async () => {
    await world.db.query(
      `insert into public.support_cases (customer_email, gmail_thread_url, order_reference, category, summary, reply_or_recommendation, status)
       values ('pat@example.com', 'https://mail.google.com/mail/u/0/#inbox/abc123', 'Ab12Cd34', 'delivery', 'Asked where the parcel is.', 'Sent the tracking link.', 'waiting_on_customer')`,
    );
    await world.db.query("update public.support_cases set status = 'closed'");
  });
  await denied("email_agent", "delete from public.support_cases");
  const [saved] = await world.rows(
    "select status, case_date, updated_at >= created_at as touched from support_cases",
  );
  assert.equal(saved.status, "closed");
  assert.equal(saved.touched, true);
  // A case holds a short summary, not an email: bad values are refused.
  const refuses = (values: string) =>
    assert.rejects(
      world.as("email_agent", () =>
        world.db.query(
          `insert into public.support_cases (customer_email, category, summary, status, gmail_thread_url, order_reference) values (${values})`,
        ),
      ),
    );
  await refuses(
    `'pat@example.com', 'delivery', '${"x".repeat(1001)}', 'open', null, null`,
  );
  await refuses("'pat@example.com', 'gossip', 'x', 'open', null, null");
  await refuses("'pat@example.com', 'delivery', 'x', 'done', null, null");
  await refuses(
    "'pat@example.com', 'delivery', 'x', 'open', 'https://evil.example/thread', null",
  );
  await refuses("'pat@example.com', 'delivery', 'x', 'open', null, 'NoSuch01'");
  await refuses("'Pat@Example.com', 'delivery', 'x', 'open', null, null");
  // The migration can be run again without harm.
  for (const sql of MIGRATIONS) await world.db.exec(sql);
  assert.equal((await world.rows("select 1 from orders")).length, 1);
  // The email agent cannot log in until the owner gives it a password.
  assert.deepEqual(
    await world.rows(
      "select rolcanlogin, rolbypassrls from pg_roles where rolname = 'email_agent'",
    ),
    [{ rolcanlogin: false, rolbypassrls: false }],
  );
});

const SECRET = "whsec_supabase_test_secret";
const signed = (type: string, object: unknown) => {
  const payload = JSON.stringify({ id: "evt_1", type, data: { object } });
  return new Request(`${ORIGIN}/api/stripe/webhook`, {
    method: "POST",
    headers: {
      "stripe-signature": signWebhookPayload(
        payload,
        SECRET,
        Math.floor(Date.now() / 1000),
      ),
    },
    body: payload,
  });
};
/** Stripe's answers for the one session, and a switch for the database. */
function shop(world: Db | null, database: "up" | "down" | "error" = "up") {
  const reply = world ? supabaseReply(world) : null;
  return fakeFetch(async (url, init) => {
    if (url.startsWith(URL_)) {
      if (database === "down") throw new TypeError("fetch failed");
      if (database === "error")
        return jsonReply({ message: "pat@example.com is not valid" }, 500);
      return (await reply!(url, init))!;
    }
    if (url.includes("/line_items"))
      return jsonReply({
        data: [
          {
            quantity: 1,
            price: {
              product: { metadata: { product_id: "sample-tee", size: "M" } },
            },
          },
        ],
      });
    if (url.includes("api.stripe.com")) return jsonReply(session());
    throw new TypeError("printer unreachable");
  });
}

test("a paid order is copied by the payment webhook, and a refund is marked", async () => {
  const world = await database();
  const net = shop(world);
  await withEnv(
    { ...env, STRIPE_WEBHOOK_SECRET: SECRET, PRINTFUL_API_TOKEN: undefined },
    () =>
      withFetch(net.impl, async () => {
        const lines = await captureLogs(async () => {
          for (let n = 0; n < 2; n += 1)
            assert.equal(
              (
                await STRIPE_WEBHOOK(
                  signed("checkout.session.completed", session()),
                )
              ).status,
              200,
            );
        });
        // With no printer connected the order is held for a person, as before.
        assert.deepEqual(
          await world.rows(
            "select reference, customer_email, status, items from orders",
          ),
          [
            {
              reference: "Ab12Cd34",
              customer_email: "pat@example.com",
              status: "held",
              items: [{ design: "sample-tee", size: "M", quantity: 1 }],
            },
          ],
        );
        assert.ok(
          lines.includes('[supabase] {"what":"order","state":"written"}'),
        );
        // The log says what happened, never who.
        assert.doesNotMatch(
          lines.join("\n"),
          /pat@example|Pat Sample|Secret Street/i,
        );
        await captureLogs(async () =>
          assert.equal(
            (
              await STRIPE_WEBHOOK(
                signed("charge.refunded", {
                  id: "ch_1",
                  payment_intent: "pi_test123",
                }),
              )
            ).status,
            200,
          ),
        );
        assert.deepEqual(await world.rows("select status from orders"), [
          { status: "refunded" },
        ]);
      }),
  );
});

test("with the database down, unreachable or not set up, the order flow is exactly as before", async () => {
  const run = async (
    values: Record<string, string | undefined>,
    net: ReturnType<typeof shop>,
  ) => {
    let status = 0;
    let lines: string[] = [];
    await withEnv({ ...env, STRIPE_WEBHOOK_SECRET: SECRET, ...values }, () =>
      withFetch(net.impl, async () => {
        lines = await captureLogs(async () => {
          status = (
            await STRIPE_WEBHOOK(
              signed("checkout.session.completed", session()),
            )
          ).status;
        });
      }),
    );
    return { status, lines, calls: net.calls };
  };
  const noPrinter = { PRINTFUL_API_TOKEN: undefined };
  // Not set up: the same answer and the same lines as a shop with no database, and it is never called.
  const off = await run(
    { ...noPrinter, SUPABASE_URL: undefined, SUPABASE_SECRET_KEY: undefined },
    shop(null),
  );
  assert.equal(off.status, 200);
  assert.ok(!off.lines.some((line) => line.startsWith("[supabase]")));
  assert.ok(!off.calls.some((call) => call.url.includes("supabase")));
  for (const state of ["down", "error"] as const) {
    const result = await run(noPrinter, shop(null, state));
    assert.equal(result.status, 200, state);
    // Everything the webhook logged before is still logged, in the same order.
    assert.deepEqual(
      result.lines.filter((line) => !line.startsWith("[supabase]")),
      off.lines,
    );
    const line = result.lines.find((entry) => entry.startsWith("[supabase]"))!;
    assert.match(line, /"state":"failed"/);
    // The database's own error text can repeat what was sent; it is not logged.
    assert.doesNotMatch(result.lines.join("\n"), /pat@example|is not valid/);
  }
  // The printer unreachable still answers 500 so Stripe tries again, database or no database.
  // Only where this copy of the kit holds the printer (tests/paid-kit.test.ts: the paid kit does).
  for (const state of isProvider("printful") ? (["up", "down"] as const) : []) {
    const world = state === "up" ? await database() : null;
    const result = await run(
      { PRINTFUL_API_TOKEN: "printer-token-" + "p".repeat(20) },
      shop(world, state),
    );
    assert.equal(result.status, 500, state);
    // The payment is still copied, as paid, when the database is there.
    if (world)
      assert.deepEqual(await world.rows("select status from orders"), [
        { status: "paid" },
      ]);
  }
  // copyOrder itself never throws, whatever it is handed.
  for (const bad of [{}, { id: 5 }, session({ customer_details: null })])
    assert.notEqual(
      (await copyOrder(bad, null, { env, fetchImpl: shop(null, "down").impl }))
        .state,
      "written",
    );
  // A refund event with the database down is still acknowledged.
  await withEnv({ ...env, STRIPE_WEBHOOK_SECRET: SECRET }, () =>
    withFetch(shop(null, "down").impl, async () => {
      await captureLogs(async () =>
        assert.equal(
          (
            await STRIPE_WEBHOOK(
              signed("charge.refunded", { payment_intent: "pi_test123" }),
            )
          ).status,
          200,
        ),
      );
    }),
  );
});

test("no agent job, and nothing the public log or the chat uses, can reach these tables", () => {
  const harness = testHarness();
  for (const job of harness.jobs) {
    const text = job.kind === "agent" ? renderPrompt(harness, job) : job.body;
    assert.doesNotMatch(text, /supabase|sync-orders|support_cases/i, job.id);
    for (const permission of job.may)
      assert.doesNotMatch(
        permission.values.join(" "),
        /sync-orders|supabase/i,
        job.id,
      );
  }
  // The scripts behind the shop log and the weekly numbers, and the site chat, never touch it.
  for (const file of [
    "harness/tools/numbers.ts",
    "harness/tools/check-log.ts",
    "harness/tools/order-lookup.ts",
    "harness/tools/journal.ts",
    "harness/lib/sources.ts",
    "src/lib/chat.ts",
    "src/lib/chat-facts.ts",
    "src/app/api/chat/route.ts",
  ])
    assert.doesNotMatch(readFileSync(file, "utf8"), /supabase/i, file);
  // The secret key is never given a name the browser could read.
  assert.doesNotMatch(
    readFileSync(".env.example", "utf8"),
    /NEXT_PUBLIC_SUPABASE/,
  );
  // The migration grants the public keys nothing and holds no password.
  const sql = MIGRATIONS.join("\n");
  assert.doesNotMatch(sql, /grant [^;]* to (anon|authenticated|public)\b/i);
  assert.doesNotMatch(sql, /\bpassword\s+'/i);
  assert.match(sql, /create role email_agent nologin/);
});
