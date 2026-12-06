import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { POST as SIGNUP } from "../src/app/api/signup/route";
import { products } from "../src/lib/catalog";
import { DESCRIBED_JOBS, PUBLIC_JOBS } from "../src/lib/jobs-public";
import { signupLimiter } from "../src/lib/ratelimit";
import { getResendConfig } from "../src/lib/resend";
import { logDate, shopLog, shopStatus } from "../src/lib/shop-log";
import sitemap from "../src/app/sitemap";
import {
  fakeFetch,
  jsonReply,
  postJson,
  TEST_KEY,
  withEnv,
  withFetch,
} from "./helpers";

const SHOP_SEGMENT = "11111111-1111-4111-8111-111111111111";
const KIT_SEGMENT = "22222222-2222-4222-8222-222222222222";
const RESEND_KEY = "re_" + "a".repeat(20);

beforeEach(() => signupLimiter.reset());

test("the kit waitlist and the shop list are separate segments", async () => {
  const env = {
    RESEND_API_KEY: RESEND_KEY,
    RESEND_SEGMENT_ID: SHOP_SEGMENT,
    RESEND_KIT_SEGMENT_ID: KIT_SEGMENT,
  };
  assert.equal(getResendConfig(env)?.segmentId, SHOP_SEGMENT);
  assert.equal(getResendConfig(env, "kit")?.segmentId, KIT_SEGMENT);
  // The kit list is not connected just because the shop list is.
  assert.equal(
    getResendConfig({ ...env, RESEND_KIT_SEGMENT_ID: undefined }, "kit"),
    null,
  );

  const resend = fakeFetch(() => jsonReply({ id: "contact_1" }));
  await withEnv(env, async () => {
    await withFetch(resend.impl, async () => {
      const kit = await SIGNUP(
        postJson("/api/signup", { email: "Dev@Example.com", list: "kit" }),
      );
      assert.deepEqual(await kit.json(), { ok: true, stored: true });
      const shop = await SIGNUP(
        postJson("/api/signup", {
          email: "dev@example.com",
          list: "anything-else",
        }),
      );
      assert.deepEqual(await shop.json(), { ok: true, stored: true });
    });
  });
  const segments = resend.calls.map(
    (call) => JSON.parse(String(call.init.body)).segments[0].id,
  );
  assert.deepEqual(segments, [KIT_SEGMENT, SHOP_SEGMENT]);
});

test("the shop log is newest first, every entry has a source, and dates are New Zealand dates", () => {
  assert.ok(shopLog.length >= 1);
  for (let index = 1; index < shopLog.length; index += 1)
    assert.ok(
      Date.parse(shopLog[index - 1].at) >= Date.parse(shopLog[index].at),
    );
  for (const entry of shopLog) {
    assert.ok(entry.source.trim().length > 3, entry.text);
    assert.ok(entry.text.trim().length > 3);
    assert.ok(!Number.isNaN(Date.parse(entry.at)));
    // Until the harness runs, every line is honestly marked as written by a person.
    assert.ok(
      entry.job === "human" || PUBLIC_JOBS.some((job) => job.id === entry.job),
      entry.job,
    );
  }
  // 11:30 pm UTC on the 16th is already the 17th in New Zealand.
  assert.match(logDate({ at: "2026-11-16T23:30:00Z" }), /^17 Nov/);
});

test("the status line is worked out from the shop's state, not written by hand", () => {
  const value = (env: Record<string, string | undefined>, label: string) =>
    shopStatus(env).find((item) => item.label === label)?.value;
  assert.equal(value({}, "checkout"), "demo, no money taken");
  assert.equal(value({ STRIPE_SECRET_KEY: TEST_KEY }, "checkout"), "open");
  assert.equal(value({}, "kit"), "waitlist");
  assert.equal(value({ KIT_SALES: "open" }, "kit"), "on sale");
  assert.equal(value({}, "last log entry"), logDate(shopLog[0]));
});

test("the site map covers the kit, the log and everything on sale", () => {
  const entries = sitemap();
  const paths = entries.map((entry) => new URL(entry.url).pathname);
  for (const expected of [
    "/kit",
    "/log",
    "/shop",
    "/shop/tees",
    ...products.map((p) => `/products/${p.slug}`),
  ])
    assert.ok(paths.includes(expected), expected);
  assert.ok(!paths.some((path) => /caps|crewnecks/.test(path)));
  for (const entry of entries) assert.ok(entry.lastModified, entry.url);
});

test("each public job is described once, with where it stops and asks", () => {
  assert.equal(
    new Set(DESCRIBED_JOBS.map((job) => job.id)).size,
    DESCRIBED_JOBS.length,
  );
  assert.equal(DESCRIBED_JOBS.length, 7);
  // The site shows the ones this copy of the kit holds, and no other.
  for (const job of PUBLIC_JOBS) assert.ok(DESCRIBED_JOBS.includes(job));
  for (const job of DESCRIBED_JOBS) {
    assert.ok(job.does.length > 20 && job.stops.length > 20, job.id);
    assert.match(job.kind, /Agent|no agent/);
  }
});
