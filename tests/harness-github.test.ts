import test from "node:test";
import assert from "node:assert/strict";
import { loadHarness, type Harness } from "../harness/lib/job";
import {
  githubPullRequests,
  HOST_FACTS,
  proposals,
} from "../harness/lib/sources";
import { runDoctor } from "../harness/tools/doctor";
import { numbersTable, type Numbers } from "../harness/tools/numbers";
import { fakeFetch, jsonReply, testHarness } from "./helpers";

/**
 * GitHub as the code host. Replies are shaped like GitHub's REST
 * documentation; nothing here has been run against GitHub itself.
 */
const shipped = testHarness();
const onGithub: Harness = {
  ...shipped,
  config: {
    ...shipped.config,
    repository: { ...shipped.config.repository, host: "github" },
  },
};
// Put together here so no file holds something shaped like a whole token.
const TOKEN = ["github", "pat", "x".repeat(30)].join("_");
const env = { HARNESS_GITHUB_TOKEN: TOKEN, HARNESS_GITHUB_REPO: "owner/shop" };

const pull = (number: number, over: Record<string, unknown> = {}) => ({
  number,
  title: `Change ${number}`,
  state: "open",
  updated_at: "2026-11-19T00:00:00Z",
  merged_at: null,
  labels: [{ name: "harness" }],
  html_url: `https://github.com/owner/shop/pull/${number}`,
  ...over,
});

test("open pull requests are read with a token in the header, never in the address", async () => {
  const net = fakeFetch(() =>
    jsonReply([pull(7, { labels: [{ name: "needs-owner" }] }), pull(8)]),
  );
  const result = await githubPullRequests("opened", null, env, net.impl);
  assert.deepEqual(result, {
    available: true,
    value: [
      {
        iid: 7,
        title: "Change 7",
        state: "opened",
        labels: ["needs-owner"],
        url: "https://github.com/owner/shop/pull/7",
      },
      {
        iid: 8,
        title: "Change 8",
        state: "opened",
        labels: ["harness"],
        url: "https://github.com/owner/shop/pull/8",
      },
    ],
  });
  assert.equal(net.calls.length, 1);
  const call = net.calls[0];
  assert.match(
    call.url,
    /^https:\/\/api\.github\.com\/repos\/owner\/shop\/pulls\?state=open&/,
  );
  assert.ok(!call.url.includes(TOKEN));
  assert.equal(
    (call.init.headers as Record<string, string>).Authorization,
    `Bearer ${TOKEN}`,
  );
  // It only ever reads.
  assert.equal(call.init.method ?? "GET", "GET");
});

test("merged means closed with a merge date inside the period, not merely closed", async () => {
  const since = new Date("2026-11-13T00:00:00Z");
  const net = fakeFetch(() =>
    jsonReply([
      pull(12, { state: "closed", merged_at: "2026-11-18T03:00:00Z" }),
      // Closed without merging: not a merged change.
      pull(11, { state: "closed", merged_at: null }),
      // Merged before the period, though touched since.
      pull(10, { state: "closed", merged_at: "2026-11-01T00:00:00Z" }),
      // Too old to matter: reading stops here.
      pull(9, {
        state: "closed",
        updated_at: "2026-11-02T00:00:00Z",
        merged_at: "2026-11-02T00:00:00Z",
      }),
      pull(8, { state: "closed", merged_at: "2026-11-17T00:00:00Z" }),
    ]),
  );
  const result = await githubPullRequests("merged", since, env, net.impl);
  assert.ok(result.available);
  assert.deepEqual(
    result.available && result.value.map((p) => [p.iid, p.state]),
    [[12, "merged"]],
  );
  assert.match(net.calls[0].url, /state=closed&sort=updated&direction=desc/);
});

test("a full page is followed by the next one", async () => {
  const net = fakeFetch((url) =>
    jsonReply(
      /[?&]page=1(&|$)/.test(url)
        ? Array.from({ length: 100 }, (_, index) => pull(index + 1))
        : [pull(101)],
    ),
  );
  const result = await githubPullRequests("opened", null, env, net.impl);
  assert.equal(result.available && result.value.length, 101);
  assert.equal(net.calls.length, 2);
});

test("what is missing or wrong is said plainly, and nothing is fetched", async () => {
  const none = fakeFetch(() => jsonReply([]));
  assert.deepEqual(await githubPullRequests("opened", null, {}, none.impl), {
    available: false,
    reason: "HARNESS_GITHUB_TOKEN or HARNESS_GITHUB_REPO is not set",
  });
  assert.deepEqual(
    await githubPullRequests(
      "opened",
      null,
      { ...env, HARNESS_GITHUB_REPO: "owner/shop/../../user" },
      none.impl,
    ),
    { available: false, reason: "HARNESS_GITHUB_REPO must be owner/name" },
  );
  assert.equal(none.calls.length, 0);
  const refused = fakeFetch(() =>
    jsonReply({ message: "Bad credentials" }, 401),
  );
  assert.deepEqual(
    await githubPullRequests("opened", null, env, refused.impl),
    { available: false, reason: "GitHub answered 401" },
  );
  const down = fakeFetch(() => {
    throw new Error("offline");
  });
  assert.deepEqual(await githubPullRequests("opened", null, env, down.impl), {
    available: false,
    reason: "GitHub could not be reached",
  });
  assert.equal(
    (await proposals("bitbucket", "opened", null, env, none.impl)).available,
    false,
  );
});

test("the host in the config decides which service is asked", async () => {
  const net = fakeFetch(() => jsonReply([]));
  await proposals("github", "opened", null, env, net.impl);
  await proposals(
    "gitlab",
    "opened",
    null,
    { HARNESS_GITLAB_TOKEN: "t", HARNESS_GITLAB_PROJECT: "1" },
    net.impl,
  );
  assert.match(net.calls[0].url, /^https:\/\/api\.github\.com\//);
  assert.match(net.calls[1].url, /^https:\/\/gitlab\.com\/api\/v4\//);
});

test("doctor checks the token for the host the shop uses", async () => {
  const adapter = { mail: { server: "shopmail" } };
  const unset = await runDoctor({
    env: {},
    harness: onGithub,
    adapter,
    fetchImpl: fakeFetch(() => jsonReply([])).impl,
  });
  const row = (rows: typeof unset) =>
    rows.find((r) => r.name === "Repository token")!;
  assert.equal(row(unset).status, "not set");
  assert.match(
    row(unset).detail,
    /HARNESS_GITHUB_TOKEN and HARNESS_GITHUB_REPO/,
  );
  assert.match(row(unset).detail, /pull requests/);
  const net = fakeFetch((url) =>
    url.startsWith("https://api.github.com/")
      ? jsonReply([pull(1), pull(2)])
      : jsonReply({}, 404),
  );
  const set = await runDoctor({
    env,
    harness: onGithub,
    adapter,
    fetchImpl: net.impl,
  });
  assert.equal(row(set).status, "pass");
  assert.match(row(set).detail, /can read pull requests \(2 open\)/);
  // No row ever holds the token.
  assert.ok(!JSON.stringify(set).includes(TOKEN));
  const odd = await runDoctor({
    env,
    harness: {
      ...shipped,
      config: {
        ...shipped.config,
        repository: { ...shipped.config.repository, host: "elsewhere" },
      },
    },
    adapter,
    fetchImpl: net.impl,
  });
  assert.equal(row(odd).status, "fail");
});

test("the weekly table names the host it read", () => {
  const numbers: Numbers = {
    period: { label: "week 47", from: "", to: "" },
    repositoryHost: "github",
    orders: { available: false, reason: "x" },
    printer: { available: false, reason: "x" },
    waitlist: {
      shop: { available: false, reason: "x" },
      kit: { available: false, reason: "x" },
    },
    mergeRequests: { available: false, reason: "GitHub answered 401" },
    jobs: {},
  };
  assert.match(numbersTable(numbers), /Pull requests.*GitHub answered 401/);
  assert.match(
    numbersTable({ ...numbers, repositoryHost: undefined }),
    /Merge requests/,
  );
  assert.equal(HOST_FACTS.github.request, "pull request");
});
