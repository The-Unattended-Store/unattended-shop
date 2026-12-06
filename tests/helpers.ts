import { existsSync } from "node:fs";
import path from "node:path";
import { loadHarness } from "../harness/lib/job";
/** Shared by the test files. Nothing here touches the network. */

export const ORIGIN = "https://unattended.test";
export const TEST_KEY = "sk_test_" + "a".repeat(24);
export const LIVE_KEY = "sk_live_" + "b".repeat(24);
export const LICENCE_SECRET = "test-licence-secret-".padEnd(40, "x");

/** Runs a block with temporary environment values, then restores them. */
export async function withEnv(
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

export type Call = { url: string; init: RequestInit };

/**
 * A stand-in for fetch. `reply` decides the answer for each call; every call
 * is recorded so a test can check what was sent and where.
 */
export function fakeFetch(
  reply: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  const calls: Call[] = [];
  const impl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    return reply(url, init);
  }) as typeof fetch;
  return { impl, calls };
}

/** Swaps the global fetch for the length of a block. */
export async function withFetch(
  impl: typeof fetch,
  run: () => Promise<void> | void,
) {
  const original = globalThis.fetch;
  globalThis.fetch = impl;
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

export const jsonReply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

/** Collects console.log and console.error lines for the length of a block. */
export async function captureLogs(run: () => Promise<void> | void) {
  const lines: string[] = [];
  const log = console.log;
  const error = console.error;
  console.log = (...args: unknown[]) => void lines.push(args.join(" "));
  console.error = (...args: unknown[]) => void lines.push(args.join(" "));
  try {
    await run();
  } finally {
    console.log = log;
    console.error = error;
  }
  return lines;
}

export const postJson = (
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: ORIGIN,
      Host: "unattended.test",
      ...headers,
    },
    body: JSON.stringify(body),
  });

/**
 * Where the tests' shop keeps a file: the fixture shop's copy when this is a
 * kit (see tests/fixture-shop.mjs), and the shop's own file otherwise.
 */
const FIXTURES: Record<string, string> = {
  "shop.config.json": "tests/fixtures/shop.config.json",
  "harness/harness.config.json": "tests/fixtures/harness/harness.config.json",
  "harness/packs/print-on-demand/printful-map.json":
    "tests/fixtures/printful-map.json",
  "content/shop-log.json": "tests/fixtures/shop-log.json",
  "src/lib/designs.ts": "tests/fixtures/designs.ts",
};
export const hasFixtureShop = () =>
  existsSync("tests/fixtures/shop.config.json");
/**
 * The paid kit's fixture shop has the paid parts switched on: its own copy of
 * a file, under tests/fixtures/paid/, is read first when it is there.
 */
const paidFirst = (file: string) => {
  const paid = file.replace("tests/fixtures/", "tests/fixtures/paid/");
  return existsSync(paid) ? paid : file;
};
export const shopFile = (file: string) =>
  hasFixtureShop() && FIXTURES[file] ? paidFirst(FIXTURES[file]) : file;

/** The harness as the tests' shop configures it. The jobs are always the real ones. */
export const testHarness = () =>
  loadHarness(
    "harness",
    hasFixtureShop()
      ? path.dirname(shopFile("harness/harness.config.json"))
      : "harness",
  );
