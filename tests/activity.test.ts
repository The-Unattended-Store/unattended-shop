import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { GET, POST } from "../src/app/api/activity/route";
import { designOn } from "../src/components/SiteAnalytics";
import {
  addActivity,
  liveActivity,
  logPageName,
  looksAutomated,
  noteCheck,
  noteOrder,
  placeFrom,
  placeLabel,
  recentActivity,
  visitorEvent,
} from "../src/lib/activity";
import { ago, readFeed, sentence } from "../src/lib/activity-text";
import { garmentNoun, isAvailable, products } from "../src/lib/catalog";
import { healthReport } from "../src/lib/health";
import { activityLimiter } from "../src/lib/ratelimit";
import { wouldTell } from "../src/lib/visit-choice";
import {
  fakeFetch,
  jsonReply,
  LIVE_KEY,
  ORIGIN,
  withEnv,
  withFetch,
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
const on = {
  LIVE_ACTIVITY: "city",
  SUPABASE_URL: URL_,
  SUPABASE_SECRET_KEY: "sb_secret_for_tests",
  VERCEL: "1",
};
const CASTS: Record<string, Record<string, string>> = {
  add_activity: {
    p_kind: "text",
    p_subject: "text",
    p_quantity: "integer",
    p_city: "text",
    p_country: "text",
  },
  recent_activity: { p_limit: "integer" },
  count_total: {
    p_metric: "text",
    p_subject: "text",
    p_country: "text",
    p_zone: "text",
  },
};

/** The database's web address, answered by the real functions as the shop server's role. */
function supabaseReply(world: Db) {
  return async (url: string, init: RequestInit): Promise<Response> => {
    assert.ok(url.startsWith(`${URL_}/rest/v1/rpc/`), url);
    const name = url.split("/").pop()!;
    const headers = init.headers as Record<string, string>;
    assert.equal(headers.apikey, on.SUPABASE_SECRET_KEY);
    const args = JSON.parse(String(init.body)) as Record<string, unknown>;
    const keys = Object.keys(args);
    const result = await world.as("service_role", () =>
      world.db.query<{ answer: unknown }>(
        `select public.${name}(${keys.map((key, n) => `${key} => $${n + 1}::${CASTS[name][key]}`).join(", ")}) as answer`,
        keys.map((key) => args[key]),
      ),
    );
    return jsonReply(result.rows[0].answer);
  };
}

const design = products.find(isAvailable)!;
const other = products.filter(isAvailable)[1] ?? products[1];
const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const visitor = (extra: Record<string, string> = {}) =>
  new Headers({
    "user-agent": BROWSER,
    "x-vercel-ip-country": "NZ",
    "x-vercel-ip-city": "Auckland",
    "x-forwarded-for": "203.0.113.9",
    ...extra,
  });
const AUCKLAND = { city: "Auckland", country: "NZ" };
const view = (subject = design.slug, place = AUCKLAND) => ({
  kind: "view" as const,
  subject,
  quantity: null,
  place,
});

test("the live window is off unless LIVE_ACTIVITY names a level and the database is connected", () => {
  assert.equal(liveActivity({}), "off");
  assert.equal(liveActivity({ ...on, LIVE_ACTIVITY: "true" }), "off");
  assert.equal(liveActivity({ ...on, LIVE_ACTIVITY: "on" }), "off");
  assert.equal(liveActivity({ LIVE_ACTIVITY: "city" }), "off");
  assert.equal(liveActivity({ ...on, SUPABASE_SECRET_KEY: "" }), "off");
  assert.equal(liveActivity(on), "city");
  assert.equal(liveActivity({ ...on, LIVE_ACTIVITY: "country" }), "country");
  // The menu calls the page "Live" only while there is a window to look through.
  assert.equal(logPageName({}), "Shop log");
  assert.equal(logPageName(on), "Live");
  assert.equal(healthReport({}).connections.liveWindow, false);
  assert.equal(healthReport(on).connections.liveWindow, true);
});

test("a visitor's place is the host's own answer, cut to the level chosen, and nothing a client can make up", () => {
  assert.deepEqual(placeFrom(visitor(), "city", on), AUCKLAND);
  assert.deepEqual(placeFrom(visitor(), "country", on), {
    city: null,
    country: "NZ",
  });
  assert.deepEqual(placeFrom(visitor(), "off", on), {
    city: null,
    country: null,
  });
  // Off the host that sets these headers, anyone could send them.
  assert.deepEqual(placeFrom(visitor(), "city", { ...on, VERCEL: undefined }), {
    city: null,
    country: null,
  });
  assert.deepEqual(
    placeFrom(visitor({ "x-vercel-ip-city": "S%C3%A3o%20Paulo" }), "city", on)
      .city,
    "São Paulo",
  );
  // Anything that is not a place name is not shown.
  for (const city of ["<b>x</b>", "%E0%A4%A", "a".repeat(80), "12 High St"])
    assert.equal(
      placeFrom(visitor({ "x-vercel-ip-city": city }), "city", on).city,
      null,
      city,
    );
  assert.deepEqual(
    placeFrom(visitor({ "x-vercel-ip-country": "nz!" }), "city", on),
    { city: null, country: null },
  );
  assert.equal(placeLabel(AUCKLAND), "Auckland, NZ");
  assert.equal(placeLabel({ city: null, country: "NZ" }), "New Zealand");
  assert.equal(placeLabel({ city: null, country: null }), null);
});

test("a browser may report a view or a bag for a design in the catalogue, and nothing else", () => {
  const ok = { kind: "view", subject: design.slug };
  assert.deepEqual(visitorEvent(ok, visitor(), "city", on), view());
  assert.equal(
    visitorEvent({ kind: "bag", subject: design.slug }, visitor(), "city", on)
      ?.kind,
    "bag",
  );
  for (const body of [
    null,
    "view",
    { kind: "order", subject: design.slug },
    { kind: "check" },
    { kind: "view", subject: "no-such-design" },
    { kind: "view", subject: "<script>alert(1)</script>" },
    { kind: "view" },
  ])
    assert.equal(visitorEvent(body, visitor(), "city", on), null);
  assert.equal(visitorEvent(ok, visitor(), "off", on), null);
  // Crawlers, previews and scripts are not visitors.
  for (const agent of [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "curl/8.7.1",
    "Slackbot-LinkExpanding 1.0",
    "",
  ])
    assert.equal(
      visitorEvent(ok, visitor({ "user-agent": agent }), "city", on),
      null,
      agent,
    );
  assert.equal(looksAutomated(BROWSER), false);
  assert.equal(looksAutomated(null), true);
});

test("the browser says nothing once the visitor has said no, or while the window is off", () => {
  assert.equal(wouldTell(true, null), true);
  assert.equal(wouldTell(true, "ok"), true);
  assert.equal(wouldTell(true, "off"), false);
  assert.equal(wouldTell(false, null), false);
  assert.equal(designOn(`/products/${design.slug}`), design.slug);
  for (const path of ["/", "/shop", "/products", "/products/a/b", null])
    assert.equal(designOn(path), null);
});

test("events are stored without anything that says who, and read back newest first", async () => {
  const world = await database();
  const net = fakeFetch(supabaseReply(world));
  const deps = { env: on, fetchImpl: net.impl };
  assert.deepEqual(await addActivity(view(), deps), { state: "added" });
  assert.deepEqual(
    await addActivity({ ...view(other.slug), kind: "bag" }, deps),
    { state: "added" },
  );
  const columns = (
    await world.rows(
      "select column_name from information_schema.columns where table_name = 'site_activity' order by column_name",
    )
  ).map((row) => row.column_name);
  assert.deepEqual(columns, [
    "at",
    "city",
    "country",
    "id",
    "kind",
    "quantity",
    "subject",
  ]);
  const feed = await recentActivity(30, deps);
  assert.ok(feed);
  assert.equal(feed.viewsLastHour, 1);
  assert.deepEqual(
    feed.events.map((event) => [event.kind, event.place, event.product]),
    [
      [
        "bag",
        "Auckland, NZ",
        {
          name: `${other.name} ${garmentNoun(other)}`,
          href: `/products/${other.slug}`,
        },
      ],
      [
        "view",
        "Auckland, NZ",
        {
          name: `${design.name} ${garmentNoun(design)}`,
          href: `/products/${design.slug}`,
        },
      ],
    ],
  );
  // What the browser is given survives its own reading unchanged.
  assert.deepEqual(readFeed(JSON.parse(JSON.stringify(feed))), feed);
});

test("a reload is one event, a flood is capped, and old lines are deleted", async () => {
  const world = await database();
  const deps = { env: on, fetchImpl: fakeFetch(supabaseReply(world)).impl };
  assert.equal((await addActivity(view(), deps)).state, "added");
  assert.equal((await addActivity(view(), deps)).state, "left-out");
  // Someone else, somewhere else, is a second event.
  assert.equal(
    (
      await addActivity(
        view(design.slug, { city: "Dunedin", country: "NZ" }),
        deps,
      )
    ).state,
    "added",
  );
  for (let n = 0; n < 40; n += 1)
    await addActivity(
      view(design.slug, {
        city: `Town ${"abcdefghij"[n % 10]}${"klmnopqrst"[Math.floor(n / 10)]}`,
        country: "NZ",
      }),
      deps,
    );
  assert.equal(
    (await world.rows("select 1 from site_activity where kind = 'view'"))
      .length,
    30,
  );
  await world.db.exec(
    "update site_activity set at = now() - interval '15 days'",
  );
  assert.equal((await addActivity(view(), deps)).state, "added");
  assert.equal((await world.rows("select 1 from site_activity")).length, 1);
});

test("only the latest hourly check is kept", async () => {
  const world = await database();
  const deps = { env: on, fetchImpl: fakeFetch(supabaseReply(world)).impl };
  for (let n = 0; n < 3; n += 1)
    assert.equal((await noteCheck(deps)).state, "added");
  assert.deepEqual(
    await world.rows("select kind, subject, city, country from site_activity"),
    [{ kind: "check", subject: null, city: null, country: null }],
  );
  const feed = await recentActivity(30, deps);
  assert.equal(feed?.events[0].kind, "check");
  assert.equal(feed?.events[0].place, null);
});

const SESSION = "cs_live_" + "a".repeat(40) + "Ab12Cd34";
const paid = (extra: Record<string, unknown> = {}) => ({
  id: SESSION,
  payment_status: "paid",
  livemode: true,
  metadata: { kind: "physical" },
  customer_details: { email: "pat@example.com", name: "Pat Sample" },
  shipping_details: { address: { city: "Hamilton" } },
  ...extra,
});

test("a real order shows what was bought and never who bought it; a test payment shows nothing", async () => {
  const world = await database();
  const live = {
    ...on,
    STRIPE_SECRET_KEY: LIVE_KEY,
    STRIPE_ALLOW_LIVE: "true",
  };
  const database_ = supabaseReply(world);
  const net = fakeFetch((url, init) =>
    url.includes("/line_items")
      ? jsonReply({
          data: [
            {
              quantity: 2,
              price: {
                product: { metadata: { product_id: design.id, size: "M" } },
              },
            },
          ],
        })
      : database_(url, init),
  );
  const deps = { env: live, fetchImpl: net.impl };
  assert.deepEqual(await noteOrder(paid({ livemode: false }), deps), {
    state: "left-out",
  });
  assert.deepEqual(await noteOrder(paid({ payment_status: "unpaid" }), deps), {
    state: "left-out",
  });
  assert.equal(net.calls.length, 0);
  assert.deepEqual(await noteOrder(paid(), deps), { state: "added" });
  // Stripe telling us twice is still one order.
  assert.deepEqual(await noteOrder(paid(), deps), { state: "left-out" });
  assert.deepEqual(
    await world.rows(
      "select kind, subject, quantity, city, country from site_activity",
    ),
    [
      {
        kind: "order",
        subject: design.slug,
        quantity: 2,
        city: null,
        country: null,
      },
    ],
  );
  const stored = JSON.stringify(
    await world.rows("select * from site_activity"),
  );
  for (const secret of [
    "pat@example.com",
    "Pat Sample",
    "Hamilton",
    "Ab12Cd34",
  ])
    assert.ok(!stored.includes(secret), secret);
  // The kit is an order too.
  assert.deepEqual(
    await noteOrder(paid({ metadata: { kind: "digital" } }), deps),
    { state: "added" },
  );
  const feed = await recentActivity(30, deps);
  assert.deepEqual(
    feed?.events.map((event) => [event.kind, event.product?.href, event.place]),
    [
      ["order", "/kit", null],
      ["order", `/products/${design.slug}`, null],
    ],
  );
  // With the window off, nothing is asked of anyone.
  const quiet = fakeFetch(() => jsonReply({}));
  assert.deepEqual(
    await noteOrder(paid(), { env: {}, fetchImpl: quiet.impl }),
    { state: "off" },
  );
  assert.equal(quiet.calls.length, 0);
});

test("the table and its functions are closed to the public keys and the email agent", async () => {
  const world = await database();
  for (const role of ["anon", "authenticated", "email_agent"]) {
    for (const sql of [
      "select * from public.site_activity",
      "insert into public.site_activity (kind) values ('check')",
      "select public.add_activity('check')",
      "select public.recent_activity(5)",
    ])
      await assert.rejects(
        world.as(role, () => world.db.query(sql)),
        /permission denied/,
        `${role}: ${sql}`,
      );
  }
  assert.deepEqual(
    await world.rows(
      "select relrowsecurity from pg_class where relname = 'site_activity'",
    ),
    [{ relrowsecurity: true }],
  );
  // The window stands apart from the customer tables, in the database and in code.
  const sql = readFileSync(
    "supabase/migrations/20261118150000_site_activity.sql",
    "utf8",
  );
  for (const file of [
    "src/lib/activity.ts",
    "src/lib/activity-text.ts",
    "src/lib/visit-choice.ts",
    "src/app/api/activity/route.ts",
    "src/components/LiveFeed.tsx",
  ])
    assert.doesNotMatch(
      readFileSync(file, "utf8"),
      /record_order|support_cases|rpc\/set_order|customer_email|x-forwarded-for/,
      file,
    );
  assert.doesNotMatch(
    sql.replace(/^--.*$/gm, ""),
    /customers|orders|support_cases/,
  );
  // Bad values are refused by the table itself.
  for (const bad of [
    "insert into public.site_activity (kind) values ('email')",
    "insert into public.site_activity (kind, subject) values ('view', 'Not A Slug')",
    "insert into public.site_activity (kind, country) values ('view', 'nz')",
  ])
    await assert.rejects(world.db.query(bad), /check constraint/, bad);
});

test("the address visitors' browsers call: off by default, quiet answers, and a database that is down breaks nothing", async () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    POST(
      new Request(`${ORIGIN}/api/activity`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: ORIGIN,
          "user-agent": BROWSER,
          "x-vercel-ip-country": "NZ",
          "x-vercel-ip-city": "Auckland",
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
  const ok = { kind: "view", subject: design.slug };
  await withEnv(
    { LIVE_ACTIVITY: undefined, SUPABASE_URL: undefined, VERCEL: undefined },
    async () => {
      assert.equal((await post(ok)).status, 404);
      assert.equal((await GET()).status, 404);
    },
  );
  const world = await database();
  await withEnv(on, async () => {
    activityLimiter.reset();
    await withFetch(fakeFetch(supabaseReply(world)).impl, async () => {
      const answer = await post(ok);
      assert.equal(answer.status, 204);
      assert.equal(await answer.text(), "");
      // Refused or not, the answer looks the same.
      assert.equal((await post({ kind: "view", subject: "nope" })).status, 204);
      assert.equal(
        (await post(ok, { origin: "https://elsewhere.example" })).status,
        403,
      );
      assert.deepEqual(
        await world.rows(
          "select kind, subject, city, country from site_activity",
        ),
        [
          {
            kind: "view",
            subject: design.slug,
            city: "Auckland",
            country: "NZ",
          },
        ],
      );
      const shown = await GET();
      assert.equal(shown.status, 200);
      assert.match(shown.headers.get("cache-control") ?? "", /s-maxage=10/);
      const feed = readFeed(await shown.json());
      assert.equal(feed?.events.length, 1);
      assert.equal(feed?.events[0].place, "Auckland, NZ");
      // One browser cannot fill the window.
      for (let n = 0; n < 30; n += 1) await post(ok);
      assert.equal((await world.rows("select 1 from site_activity")).length, 1);
    });
    activityLimiter.reset();
    await withFetch(
      fakeFetch(() => jsonReply({ message: "down" }, 503)).impl,
      async () => {
        const logged: string[] = [];
        const error = console.error;
        console.error = (...args: unknown[]) =>
          void logged.push(args.join(" "));
        try {
          assert.equal((await post(ok)).status, 204);
        } finally {
          console.error = error;
        }
        assert.equal(logged.length, 1);
        assert.ok(!logged[0].includes("Auckland"));
        const shown = await GET();
        assert.deepEqual(await shown.json(), { events: [], viewsLastHour: 0 });
        assert.equal(shown.headers.get("cache-control"), "no-store");
      },
    );
  });
});

test("the words say only what happened, and stop saying 'is looking' once it is not true", () => {
  const now = Date.parse("2026-11-18T10:00:00Z");
  const at = (minutes: number) =>
    new Date(now - minutes * 60_000).toISOString();
  const product = { name: "Sample tee", href: "/products/sample" };
  const event = (
    kind: "view" | "bag" | "order" | "check",
    minutes: number,
  ) => ({
    at: at(minutes),
    kind,
    place: "Auckland, NZ",
    product,
    quantity: null,
  });
  assert.equal(
    sentence(event("view", 1), now).before,
    "Someone in Auckland, NZ is looking at ",
  );
  assert.equal(
    sentence(event("view", 10), now).before,
    "Someone in Auckland, NZ looked at ",
  );
  assert.equal(
    sentence({ ...event("view", 10), place: null }, now).before,
    "Someone looked at ",
  );
  const bag = sentence(event("bag", 1), now);
  assert.equal(
    `${bag.before}X${bag.after}`,
    "Someone in Auckland, NZ put X in their bag",
  );
  assert.equal(
    sentence(event("order", 1), now).before,
    "An order came in for ",
  );
  assert.equal(
    sentence({ ...event("order", 1), product: null, quantity: 3 }, now).before,
    "An order came in: 3 items",
  );
  assert.equal(sentence(event("check", 1), now).tag, "harness");
  assert.equal(ago(at(0), now), "now");
  assert.equal(ago(at(-5), now), "now");
  assert.equal(ago(at(4), now), "4m ago");
  assert.equal(ago(at(185), now), "3h ago");
  assert.equal(ago(at(60 * 50), now), "2d ago");
  // A bad answer is a quiet window, never broken text.
  assert.equal(readFeed(null), null);
  assert.equal(readFeed({ events: "no" }), null);
  assert.deepEqual(
    readFeed({
      events: [
        { at: "not a date", kind: "view", product },
        { at: at(1), kind: "nonsense", product },
        { at: at(1), kind: "view", product: null },
        {
          at: at(1),
          kind: "view",
          product: { name: "x", href: "https://evil.example" },
        },
        { at: at(1), kind: "check" },
      ],
      viewsLastHour: -4,
    }),
    {
      events: [
        {
          at: at(1),
          kind: "check",
          place: null,
          product: null,
          quantity: null,
        },
      ],
      viewsLastHour: 0,
    },
  );
});
