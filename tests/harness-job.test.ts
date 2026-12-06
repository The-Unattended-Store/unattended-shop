import test from "node:test";
import assert from "node:assert/strict";
import {
  fill,
  parseJobFile,
  placeholders,
  type HarnessConfig,
} from "../harness/lib/job";
import { parseArgs } from "../harness/lib/args";

const config: HarnessConfig = {
  shop: { name: "Sample Shop", timezone: "Pacific/Auckland" },
  owner: { title: "the owner" },
  runtime: "claude-code",
  repository: { host: "gitlab", main_branch: "main" },
  packs: [],
  journal: { dir: ".harness/ops" },
  files: { shop_log: "content/shop-log.json" },
};

const AGENT = `---
id: shop-log
name: Daily shop log
version: 1
kind: agent
trigger:
  schedule: "30 7 * * *"
  timezone: Pacific/Auckland
  manual: true
reads: [journal, merge-requests]
may:
  - repo.read
  - repo.write: [content/shop-log.json]
  - run: [harness summary, harness check-log]
  - repo.propose
approval:
  alone: [write log lines, open merge request]
  owner: [publish]
  never: [merge, send, refund, move-money, customer details]
limits: { turns: 30, minutes: 10, model: standard }
on_failure: stop-and-report
---

You write the public shop log for {{shop.name}}.
`;

const parse = (text: string, file = "jobs/shop-log.job.md") =>
  parseJobFile(text, { file, config });

/** The agent job with one line swapped, to show what the checker refuses. */
const swap = (from: string, to: string) => {
  assert.ok(AGENT.includes(from), `fixture has no "${from}"`);
  return AGENT.replace(from, to);
};

test("a complete agent job file is read into its parts", () => {
  const { job, errors } = parse(AGENT);
  assert.deepEqual(errors, []);
  assert.ok(job);
  assert.equal(job.id, "shop-log");
  assert.equal(job.kind, "agent");
  assert.deepEqual(job.trigger, {
    schedule: "30 7 * * *",
    timezone: "Pacific/Auckland",
    manual: true,
  });
  assert.deepEqual(
    job.may.map((p) => p.capability),
    ["repo.read", "repo.write", "run", "repo.propose"],
  );
  assert.deepEqual(job.may[1].values, ["content/shop-log.json"]);
  assert.deepEqual(job.limits, { turns: 30, minutes: 10, model: "standard" });
  assert.match(job.body, /^You write the public shop log/);
});

test("the checker refuses anything ambiguous about what a job may do", () => {
  const cases: [string, string, RegExp][] = [
    [
      "unknown permission",
      swap("  - repo.propose\n", "  - mail.send\n"),
      /unknown permission "mail.send"/,
    ],
    [
      "no approval section",
      AGENT.replace(/approval:[\s\S]*?never: .*\n/, ""),
      /approval is missing/,
    ],
    [
      "never and may overlap",
      swap("customer details]", "repo.propose]"),
      /under never but also allowed under may/,
    ],
    [
      "alone and never overlap",
      swap("customer details]", "open merge request]"),
      /under both alone and never/,
    ],
    [
      "agent job without the baseline",
      swap(
        "never: [merge, send, refund, move-money,",
        "never: [merge, send, refund,",
      ),
      /must list "move-money" under never/,
    ],
    [
      "path outside the repository",
      swap("[content/shop-log.json]", "[../secrets.txt]"),
      /must be a path inside the repository/,
    ],
    [
      "write permission with no paths",
      swap("  - repo.write: [content/shop-log.json]\n", "  - repo.write\n"),
      /repo.write needs a list of paths/,
    ],
    [
      "a list on a plain permission",
      swap("  - repo.propose\n", "  - repo.propose: [main]\n"),
      /repo.propose takes no list/,
    ],
    ["bad cron", swap('"30 7 * * *"', '"7:30 daily"'), /five-field cron/],
    [
      "agent job more often than hourly",
      swap('"30 7 * * *"', '"*/5 * * * *"'),
      /hourly at most/,
    ],
    [
      "made-up timezone",
      swap("timezone: Pacific/Auckland", "timezone: Mars/Olympus"),
      /real timezone/,
    ],
    [
      "no limits",
      swap("limits: { turns: 30, minutes: 10, model: standard }\n", ""),
      /needs limits/,
    ],
    [
      "unknown setting",
      swap(
        "on_failure: stop-and-report\n",
        "on_failure: stop-and-report\nauto_approve: true\n",
      ),
      /unknown setting "auto_approve"/,
    ],
    [
      "other failure behaviour",
      swap("on_failure: stop-and-report", "on_failure: retry-forever"),
      /on_failure must be/,
    ],
    [
      "unknown placeholder",
      swap("{{shop.name}}", "{{shop.password}}"),
      /unknown placeholder \{\{shop.password\}\}/,
    ],
    [
      "empty prompt",
      AGENT.replace(/\nYou write[\s\S]*$/, ""),
      /the prompt is empty/,
    ],
    [
      "event-started agent",
      swap("  manual: true\n", "  event: mail.received\n"),
      /cannot be started by an event/,
    ],
  ];
  for (const [label, text, expected] of cases) {
    const { job, errors } = parse(text);
    assert.equal(job, undefined, label);
    assert.ok(
      errors.some((error) => expected.test(error)),
      `${label}: got ${JSON.stringify(errors)}`,
    );
  }
});

test("the file name must match the job id", () => {
  const { errors } = parse(AGENT, "jobs/something-else.job.md");
  assert.match(errors.join("\n"), /must be named shop-log.job.md/);
});

test("code and script jobs name what does the work and carry no prompt settings", () => {
  const code = `---
id: purchase-delivery
name: Purchase delivery
version: 1
kind: code
trigger:
  event: stripe.checkout.session.completed
may: [payments.read, download.serve]
approval:
  alone: [issue the licence link]
  owner: []
  never: [refund, send]
on_failure: stop-and-report
entry: src/app/api/stripe/webhook/route.ts
---

Plain server code. No agent.
`;
  const ok = parseJobFile(code, {
    file: "jobs/purchase-delivery.job.md",
    config,
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.job?.trigger.event, "stripe.checkout.session.completed");
  assert.equal(ok.job?.limits, undefined);

  const noEntry = parseJobFile(code.replace(/entry: .*\n/, ""), {
    file: "jobs/purchase-delivery.job.md",
    config,
  });
  assert.match(noEntry.errors.join("\n"), /needs an entry/);

  const script = code
    .replace("kind: code", "kind: script")
    .replace("entry: src/app/api/stripe/webhook/route.ts", "entry: rm -rf /");
  const badScript = parseJobFile(script, {
    file: "jobs/purchase-delivery.job.md",
    config,
  });
  assert.match(badScript.errors.join("\n"), /must be a harness command/);
});

test("placeholders are found and filled, and an unknown one stops the render", () => {
  assert.deepEqual(
    placeholders("{{shop.name}} and {{ owner.title }} and {{shop.name}}"),
    ["shop.name", "owner.title"],
  );
  assert.equal(
    fill("Hello {{shop.name}}, ask {{owner.title}}.", config),
    "Hello Sample Shop, ask the owner.",
  );
  assert.throws(() => fill("{{shop.secret}}", config), /unknown placeholder/);
});

test("command-line options are read without guessing", () => {
  assert.deepEqual(
    parseArgs([
      "show",
      "shop-log",
      "--day",
      "2026-11-17",
      "--json",
      "--url=https://x.test",
    ]),
    {
      options: { day: "2026-11-17", json: "true", url: "https://x.test" },
      positional: ["show", "shop-log"],
    },
  );
});
