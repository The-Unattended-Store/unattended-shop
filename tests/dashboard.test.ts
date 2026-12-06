import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { POST as activityPost } from "../src/app/api/activity/route";
import { GET as dashboardGet } from "../src/app/api/dashboard/route";
import { POST as codePost } from "../src/app/api/member/code/route";
import { GET as confirmGet } from "../src/app/api/member/confirm/route";
import { POST as memberPost } from "../src/app/api/member/route";
import { isAvailable, products } from "../src/lib/catalog";
import {
  codeTicket,
  countTotal,
  dashboardOn,
  dashboardTotals,
  isMember,
  joinMember,
  linkToken,
  mail,
  memberCode,
  memberCookie,
  memberToken,
  memberTokenFrom,
  readCodeTicket,
  readLinkToken,
} from "../src/lib/dashboard";
import {
  asRange,
  dayLabel,
  litDots,
  money,
  readTotals,
} from "../src/lib/dashboard-text";
import {
  activityLimiter,
  codeTryLimiter,
  linkCeilingLimiter,
  linkPerAddressLimiter,
  signupLimiter,
} from "../src/lib/ratelimit";
import {
  fakeFetch,
  jsonReply,
  ORIGIN,
  postJson,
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
  MEMBER_DASHBOARD: undefined,
  MEMBER_SECRET: undefined,
  RESEND_API_KEY: undefined,
  RESEND_KIT_SEGMENT_ID: undefined,
  EMAIL_FROM: undefined,
  MEMBER_CONFIRM: undefined,
};
const CASTS: Record<string, Record<string, string>> = {
  add_activity: {
    p_kind: "text",
    p_subject: "text",
    p_quantity: "integer",
    p_city: "text",
    p_country: "text",
  },
  count_total: {
    p_metric: "text",
    p_subject: "text",
    p_country: "text",
    p_zone: "text",
  },
  join_member: { p_email: "text", p_zone: "text" },
  dashboard_totals: { p_days: "integer", p_zone: "text" },
};

/** The database's web address, answered by the real functions as the shop server's role. */
function supabaseReply(world: Db) {
  return async (url: string, init: RequestInit): Promise<Response> => {
    assert.ok(url.startsWith(`${URL_}/rest/v1/rpc/`), url);
    const name = url.split("/").pop()!;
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
const BROWSER =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const mailOk = async () => true;

test("the dashboard follows the live window, and can be switched off on its own", () => {
  assert.equal(dashboardOn(on), true);
  assert.equal(dashboardOn({ ...on, MEMBER_DASHBOARD: "off" }), false);
  assert.equal(dashboardOn({ ...on, LIVE_ACTIVITY: undefined }), false);
  assert.equal(dashboardOn({ ...on, SUPABASE_SECRET_KEY: undefined }), false);
});

test("counts are numbers for a day: a design view is also a page, and nothing says who", async () => {
  const world = await database();
  const deps = { env: on, fetchImpl: fakeFetch(supabaseReply(world)).impl };
  assert.equal(await countTotal("page", null, "NZ", deps), "counted");
  assert.equal(await countTotal("page", null, "NZ", deps), "counted");
  assert.equal(await countTotal("view", design.slug, "AU", deps), "counted");
  assert.equal(await countTotal("bag", design.slug, null, deps), "counted");
  assert.equal(await countTotal("check", null, null, deps), "counted");
  assert.deepEqual(
    await world.rows(
      "select metric, subject, country, n::int as n from public.daily_totals order by metric, country",
    ),
    [
      { metric: "bag", subject: design.slug, country: "", n: 1 },
      { metric: "check", subject: "", country: "", n: 1 },
      { metric: "page", subject: "", country: "AU", n: 1 },
      { metric: "page", subject: "", country: "NZ", n: 2 },
      { metric: "view", subject: design.slug, country: "AU", n: 1 },
    ],
  );
  // The table has no column that could hold an address, a browser or a person.
  assert.deepEqual(
    (
      await world.rows(
        "select column_name from information_schema.columns where table_name = 'daily_totals' order by 1",
      )
    ).map((row) => row.column_name),
    ["country", "day", "metric", "n", "subject"],
  );
  // A flood stops at the minute's ceiling.
  await world.db.exec(
    "update public.count_guard set n = 600 where minute = date_trunc('minute', now())",
  );
  assert.equal(await countTotal("page", null, "NZ", deps), "left-out");
  // The harness's own check is not a visitor and is never held back.
  assert.equal(await countTotal("check", null, null, deps), "counted");
  // Off, or the database down: nothing breaks.
  assert.equal(
    await countTotal("page", null, null, { env: { ...on, LIVE_ACTIVITY: "" } }),
    "off",
  );
  assert.equal(
    await countTotal("page", null, null, {
      env: on,
      fetchImpl: fakeFetch(() => jsonReply({}, 500)).impl,
    }),
    "failed",
  );
});

test("the totals add up real payments only, gross, and leave out anything about a buyer", async () => {
  const world = await database();
  const deps = { env: on, fetchImpl: fakeFetch(supabaseReply(world)).impl };
  await countTotal("view", design.slug, "NZ", deps);
  await countTotal("view", "a-design-that-left", "NZ", deps);
  await world.db.exec(`
    insert into public.customers (email) values ('buyer@example.com');
    insert into public.orders (reference, customer_email, kind, items, amount_total, currency, status, stripe_session_id, livemode, ordered_at)
    values
      ('REALAAAA', 'buyer@example.com', 'tees', '[{"design":"x","size":"M","quantity":2}]', 9800, 'nzd', 'shipped', 'cs_live_1', true, now()),
      ('REALBBBB', 'buyer@example.com', 'tees', '[{"design":"x","size":"L","quantity":1}]', 4900, 'nzd', 'refunded', 'cs_live_2', true, now()),
      ('TESTAAAA', 'buyer@example.com', 'tees', '[{"design":"x","size":"L","quantity":5}]', 99900, 'nzd', 'paid', 'cs_test_1', false, now());
  `);
  const totals = await dashboardTotals(7, deps);
  assert.ok(totals);
  assert.equal(totals.days.length, 7);
  const today = totals.days[6];
  assert.equal(today.views, 2);
  assert.equal(today.pages, 2);
  assert.equal(today.orders, 2);
  // Gross: the refunded order still counts as a sale; the test payment never does.
  assert.deepEqual(totals.sales, { orders: 2, units: 3, revenue: 14700 });
  assert.deepEqual(totals.harness, { checks: 0, printed: 1, shipped: 1 });
  assert.equal(totals.currency, "nzd");
  // A design that is no longer in the catalogue is not shown.
  assert.deepEqual(
    totals.designs.map((entry) => entry.href),
    [`/products/${design.slug}`],
  );
  assert.deepEqual(totals.countries, [{ country: "NZ", pages: 2 }]);
  assert.doesNotMatch(
    JSON.stringify(totals),
    /buyer|example\.com|REALAAAA|cs_live|refund/,
  );
  // Nothing counted yet reads as zeros, not as an error.
  const empty = await dashboardTotals(30, {
    env: on,
    fetchImpl: fakeFetch(supabaseReply(await database())).impl,
  });
  assert.equal(empty?.days.length, 30);
  assert.equal(empty?.since, null);
  assert.deepEqual(empty?.sales, { orders: 0, units: 0, revenue: 0 });
});

test("a member is an address and a date; a made-up address and a flood are refused", async () => {
  const world = await database();
  const calls = fakeFetch(supabaseReply(world));
  const deps = { env: on, fetchImpl: calls.impl, mailCheck: mailOk };
  assert.deepEqual(await joinMember("ada@example.com", deps), {
    state: "joined",
    fresh: true,
  });
  assert.deepEqual(await joinMember("ada@example.com", deps), {
    state: "joined",
    fresh: false,
  });
  assert.deepEqual(
    await world.rows("select email, on_kit_list from public.members"),
    [{ email: "ada@example.com", on_kit_list: false }],
  );
  assert.equal((await dashboardTotals(7, deps))?.members, 1);
  const refused = await joinMember("a@nowhere.invalid", {
    ...deps,
    mailCheck: async () => false,
  });
  assert.equal(refused.state, "refused");
  assert.equal(
    (await world.rows("select count(*)::int as n from public.members"))[0].n,
    1,
  );
  await world.db.exec(
    "insert into public.members (email) select 'bot' || g || '@example.com' from generate_series(1, 200) g",
  );
  assert.equal((await joinMember("late@example.com", deps)).state, "refused");
  // The public keys and the email agent cannot read or call any of it.
  for (const role of ["anon", "authenticated", "email_agent"])
    for (const sql of [
      "select * from public.members",
      "select * from public.daily_totals",
      "select public.join_member('x@example.com')",
      "select public.count_total('page')",
      "select public.dashboard_totals(7)",
    ])
      await assert.rejects(
        world.as(role, () => world.db.query(sql)),
        /permission denied/,
        `${role}: ${sql}`,
      );
});

test("the member cookie proves membership, holds no address, and cannot be forged or outlive its date", () => {
  const now = Date.UTC(2026, 10, 19);
  const token = memberToken(on, now)!;
  assert.match(token, /^\d{10}\.[0-9a-f]{64}$/);
  assert.equal(isMember(token, on, now), true);
  assert.equal(isMember(token, on, now + 181 * 86_400_000), false);
  assert.equal(
    isMember(token.replace(/.$/, "0"), on, now) &&
      isMember(token.replace(/.$/, "1"), on, now),
    false,
  );
  const later = `${Number(token.split(".")[0]) + 1}.${token.split(".")[1]}`;
  assert.equal(isMember(later, on, now), false);
  assert.equal(isMember(null, on, now), false);
  // A different shop's key does not open this one.
  assert.equal(
    isMember(token, { ...on, SUPABASE_SECRET_KEY: "sb_secret_other" }, now),
    false,
  );
  assert.equal(isMember(token, { ...on, MEMBER_DASHBOARD: "off" }, now), false);
  const cookie = memberCookie(token);
  assert.match(cookie, /HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(memberTokenFrom(`a=1; member=${token}; b=2`), token);
  assert.equal(memberTokenFrom("a=1"), null);
});

test("signing up opens the dashboard; without the cookie the numbers are refused", async () => {
  const world = await database();
  signupLimiter.reset();
  mail.check = mailOk;
  await withEnv(on, async () => {
    await withFetch(fakeFetch(supabaseReply(world)).impl, async () => {
      const closed = await dashboardGet(new Request(`${ORIGIN}/api/dashboard`));
      assert.equal(closed.status, 401);

      const bad = await memberPost(postJson("/api/member", { email: "nope" }));
      assert.equal(bad.status, 400);

      // A script that fills in the hidden field is told it worked and given nothing.
      const bot = await memberPost(
        postJson("/api/member", {
          email: "bot@example.com",
          website: "https://spam.example",
        }),
      );
      assert.equal(bot.status, 200);
      assert.equal(bot.headers.get("set-cookie"), null);

      const cross = await memberPost(
        postJson(
          "/api/member",
          { email: "ada@example.com" },
          { Origin: "https://elsewhere.example" },
        ),
      );
      assert.equal(cross.status, 403);

      const joined = await memberPost(
        postJson("/api/member", { email: "Ada@Example.com" }),
      );
      assert.equal(joined.status, 200);
      const cookie = joined.headers.get("set-cookie") ?? "";
      assert.match(cookie, /^member=\d{10}\.[0-9a-f]{64}; /);
      assert.doesNotMatch(cookie, /ada|example/i);
      assert.deepEqual(await world.rows("select email from public.members"), [
        { email: "ada@example.com" },
      ]);

      const open = await dashboardGet(
        new Request(`${ORIGIN}/api/dashboard?days=7`, {
          headers: { cookie: cookie.split(";")[0] },
        }),
      );
      assert.equal(open.status, 200);
      assert.match(open.headers.get("cache-control") ?? "", /no-store/);
      const totals = readTotals(await open.json());
      assert.equal(totals?.days.length, 7);
      assert.equal(totals?.members, 1);
    });
  });
  await withEnv({ ...on, MEMBER_DASHBOARD: "off" }, async () => {
    assert.equal(
      (await dashboardGet(new Request(`${ORIGIN}/api/dashboard`))).status,
      404,
    );
    assert.equal(
      (await memberPost(postJson("/api/member", { email: "a@example.com" })))
        .status,
      404,
    );
  });
});

test("with email set up, the dashboard opens only from the emailed link", async () => {
  const world = await database();
  signupLimiter.reset();
  linkPerAddressLimiter.reset();
  linkCeilingLimiter.reset();
  mail.check = mailOk;
  const sent: { to: string[]; text: string; subject: string }[] = [];
  const database_ = supabaseReply(world);
  const reply = async (url: string, init: RequestInit) => {
    if (url === "https://api.resend.com/emails") {
      sent.push(JSON.parse(String(init.body)));
      return jsonReply({ id: "email_1" });
    }
    return database_(url, init);
  };
  const withEmail = {
    ...on,
    RESEND_API_KEY: "re_test_key_12345678",
    EMAIL_FROM: "Shop <hello@shop.example>",
  };
  await withEnv(withEmail, async () => {
    await withFetch(fakeFetch(reply).impl, async () => {
      const asked = await memberPost(
        postJson("/api/member", { email: "Ada@Example.com" }),
      );
      assert.equal(asked.status, 200);
      const answer = await asked.json();
      assert.deepEqual(Object.keys(answer).sort(), ["ok", "sent", "ticket"]);
      assert.equal(answer.sent, true);
      // The ticket the page holds says nothing readable about the address.
      assert.doesNotMatch(
        Buffer.from(answer.ticket, "base64url").toString("latin1"),
        /ada@example/,
      );
      // Asking is not joining: no cookie, no member, until the link is opened.
      assert.equal(asked.headers.get("set-cookie"), null);
      assert.deepEqual(await world.rows("select 1 from public.members"), []);
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0].to, ["ada@example.com"]);
      const link = /https:\/\/\S+/.exec(sent[0].text)![0];
      assert.ok(link.startsWith(`${ORIGIN}/api/member/confirm?t=`), link);
      // The address cannot be read out of the link.
      assert.doesNotMatch(link, /ada|example\.com/i);
      assert.doesNotMatch(
        Buffer.from(link.split("t=")[1], "base64url").toString("latin1"),
        /ada@example/,
      );

      const bad = await confirmGet(new Request(`${link.slice(0, -3)}AAA`));
      assert.equal(bad.status, 303);
      assert.match(bad.headers.get("location") ?? "", /link=expired$/);
      assert.equal(bad.headers.get("set-cookie"), null);

      const opened = await confirmGet(new Request(link));
      assert.equal(opened.status, 303);
      assert.equal(opened.headers.get("location"), `${ORIGIN}/dashboard`);
      assert.match(opened.headers.get("set-cookie") ?? "", /^member=\d{10}\./);
      assert.deepEqual(await world.rows("select email from public.members"), [
        { email: "ada@example.com" },
      ]);

      // Three links to one address in a quarter of an hour; after that the
      // form still says "sent" and sends nothing.
      for (let n = 0; n < 4; n++) {
        signupLimiter.reset();
        const again = await memberPost(
          postJson("/api/member", { email: "ada@example.com" }),
        );
        assert.equal((await again.json()).sent, true);
      }
      assert.equal(sent.length, 3);
    });
  });
  // A link runs out, and one shop's link does not open another's.
  const now = Date.UTC(2026, 10, 19);
  const token = linkToken("ada@example.com", withEmail, now)!;
  assert.equal(readLinkToken(token, withEmail, now), "ada@example.com");
  assert.equal(readLinkToken(token, withEmail, now + 31 * 60_000), null);
  assert.equal(
    readLinkToken(
      token,
      { ...withEmail, SUPABASE_SECRET_KEY: "sb_other" },
      now,
    ),
    null,
  );
  assert.equal(readLinkToken("not-a-link", withEmail, now), null);
});

test("the emailed code opens the dashboard on the page that asked for it", async () => {
  const world = await database();
  signupLimiter.reset();
  linkPerAddressLimiter.reset();
  linkCeilingLimiter.reset();
  codeTryLimiter.reset();
  mail.check = mailOk;
  const sent: { text: string; subject: string; html: string }[] = [];
  let refuse = 0;
  const database_ = supabaseReply(world);
  const reply = async (url: string, init: RequestInit) => {
    if (url === "https://api.resend.com/emails") {
      if (refuse)
        return jsonReply({ name: "invalid_idempotent_request" }, refuse);
      sent.push(JSON.parse(String(init.body)));
      return jsonReply({ id: "email_1" });
    }
    return database_(url, init);
  };
  const withEmail = {
    ...on,
    RESEND_API_KEY: "re_test_key_12345678",
    EMAIL_FROM: "Shop <hello@shop.example>",
  };
  const ask = async (email: string) =>
    (await (await memberPost(postJson("/api/member", { email }))).json()) as {
      sent?: boolean;
      ticket?: string;
      error?: string;
    };
  // The per-visitor limit is not what this test is about.
  const tryCode = (body: unknown, headers?: Record<string, string>) => {
    signupLimiter.reset();
    return codePost(postJson("/api/member/code", body, headers));
  };
  await withEnv(withEmail, async () => {
    await withFetch(fakeFetch(reply).impl, async () => {
      const { ticket } = await ask("ada@example.com");
      assert.equal(sent.length, 1);
      const code = /\b\d{6}\b/.exec(sent[0].text)![0];
      // The code leads the subject, and is in both versions of the email.
      assert.ok(sent[0].subject.startsWith(`${code} `), sent[0].subject);
      assert.ok(sent[0].html.includes(code));
      assert.match(sent[0].text, /\/api\/member\/confirm\?t=/);

      // Only from the shop's own page, six digits, and a ticket this shop made.
      assert.equal(
        (
          await tryCode(
            { code, ticket },
            { Origin: "https://elsewhere.example" },
          )
        ).status,
        403,
      );
      assert.equal((await tryCode({ code: "12345", ticket })).status, 400);
      assert.equal(
        (await tryCode({ code, ticket: "not-a-ticket" })).status,
        400,
      );
      assert.equal((await tryCode({ code })).status, 400);
      assert.deepEqual(await world.rows("select 1 from public.members"), []);

      const wrong = code === "000000" ? "000001" : "000000";
      const missed = await tryCode({ code: wrong, ticket });
      assert.equal(missed.status, 400);
      assert.equal(missed.headers.get("set-cookie"), null);
      assert.deepEqual(await world.rows("select 1 from public.members"), []);

      // Typed with a space, as people do.
      const opened = await tryCode({
        code: `${code.slice(0, 3)} ${code.slice(3)}`,
        ticket,
      });
      assert.equal(opened.status, 200);
      assert.deepEqual(await opened.json(), { ok: true });
      const cookie = opened.headers.get("set-cookie") ?? "";
      assert.match(cookie, /^member=\d{10}\.[0-9a-f]{64}; /);
      assert.equal(
        isMember(cookie.split(";")[0].split("=")[1], withEmail),
        true,
      );
      assert.deepEqual(await world.rows("select email from public.members"), [
        { email: "ada@example.com" },
      ]);

      // A second press the email service refuses as a repeat still gets a
      // ticket, and it carries the code already sent.
      signupLimiter.reset();
      refuse = 409;
      const again = await ask("ada@example.com");
      assert.equal(again.sent, true);
      assert.equal(readCodeTicket(again.ticket, withEmail)?.code, code);
      assert.equal(sent.length, 1);
      // Any other refusal is still a failure.
      signupLimiter.reset();
      refuse = 500;
      assert.match((await ask("ada@example.com")).error ?? "", /not working/);
      refuse = 0;

      // Five guesses at one address in half an hour, then even the right
      // code is refused.
      signupLimiter.reset();
      linkPerAddressLimiter.reset();
      codeTryLimiter.reset();
      const other = await ask("grace@example.com");
      const right = readCodeTicket(other.ticket, withEmail)!.code;
      const miss = right === "000000" ? "000001" : "000000";
      for (let n = 0; n < 5; n++) {
        signupLimiter.reset();
        assert.equal(
          (await tryCode({ code: miss, ticket: other.ticket })).status,
          400,
        );
      }
      signupLimiter.reset();
      const locked = await tryCode({ code: right, ticket: other.ticket });
      assert.equal(locked.status, 429);
      assert.equal(locked.headers.get("set-cookie"), null);
      assert.deepEqual(
        await world.rows(
          "select 1 from public.members where email = 'grace@example.com'",
        ),
        [],
      );
    });
  });

  // The same code for the whole of one sending window, six digits always,
  // and a different shop works out a different one.
  const now = Date.UTC(2026, 10, 19);
  const first = memberCode("ada@example.com", withEmail, now)!;
  assert.match(first, /^\d{6}$/);
  assert.equal(memberCode("ada@example.com", withEmail, now + 119_000), first);
  const codes = new Set(
    Array.from({ length: 40 }, (_, n) =>
      memberCode("ada@example.com", withEmail, now + n * 120_000),
    ),
  );
  assert.ok(codes.size > 30);
  // A ticket runs out with the link, and one shop's ticket is not another's.
  const ticket = codeTicket("ada@example.com", withEmail, now)!;
  assert.deepEqual(readCodeTicket(ticket, withEmail, now), {
    email: "ada@example.com",
    code: first,
  });
  assert.equal(readCodeTicket(ticket, withEmail, now + 31 * 60_000), null);
  assert.equal(
    readCodeTicket(
      ticket,
      { ...withEmail, SUPABASE_SECRET_KEY: "sb_other" },
      now,
    ),
    null,
  );
  // A ticket is not a link, and a link is not a ticket.
  assert.equal(readLinkToken(ticket, withEmail, now), null);
  assert.equal(
    readCodeTicket(
      linkToken("ada@example.com", withEmail, now),
      withEmail,
      now,
    ),
    null,
  );
});

test("a page opened is counted for the day; a crawler and a 'Don't count me' browser are not", async () => {
  const world = await database();
  activityLimiter.reset();
  const post = (body: unknown, agent = BROWSER) =>
    activityPost(
      postJson("/api/activity", body, {
        "user-agent": agent,
        "x-vercel-ip-country": "NZ",
        "x-vercel-ip-city": "Auckland",
      }),
    );
  await withEnv(on, async () => {
    await withFetch(fakeFetch(supabaseReply(world)).impl, async () => {
      assert.equal((await post({ kind: "page" })).status, 204);
      assert.equal((await post({ kind: "page" })).status, 204);
      assert.equal(
        (await post({ kind: "view", subject: design.slug })).status,
        204,
      );
      assert.equal((await post({ kind: "page" }, "Googlebot/2.1")).status, 204);
      assert.equal((await post({ kind: "page", subject: "x" })).status, 204);
    });
  });
  assert.deepEqual(
    await world.rows(
      "select metric, country, sum(n)::int as n from public.daily_totals group by 1, 2 order by 1",
    ),
    [
      { metric: "page", country: "NZ", n: 4 },
      { metric: "view", country: "NZ", n: 1 },
    ],
  );
  // The window shows the design view once and never a plain page.
  assert.deepEqual(await world.rows("select kind from public.site_activity"), [
    { kind: "view" },
  ]);
});

test("the dashboard's words and dots: money, days, ranges, and never a dark bar for a real number", () => {
  assert.equal(money(14700, "nzd"), "$147");
  assert.equal(money(14750, "nzd"), "$147.50");
  assert.equal(dayLabel("2026-11-17"), "Tue 17 Nov");
  assert.equal(asRange("7"), 7);
  assert.equal(asRange("9999"), 30);
  assert.equal(asRange(null), 30);
  assert.equal(litDots(0, 100, 12), 0);
  assert.equal(litDots(1, 1000, 12), 1);
  assert.equal(litDots(1000, 1000, 12), 12);
  assert.equal(readTotals({ nope: true }), null);
  // What reaches the page is numbers and catalogue names only.
  const read = readTotals({
    days: [{ day: "2026-11-19", pages: 3, views: -4, revenue: "lots" }],
    designs: [{ name: "A tee", href: "/products/a", views: 2, bags: 0 }],
    countries: [{ country: "nz", pages: 2 }],
  });
  assert.deepEqual(read?.days, [
    { day: "2026-11-19", pages: 3, views: 0, bags: 0, orders: 0, revenue: 0 },
  ]);
  assert.deepEqual(read?.countries, []);
});
