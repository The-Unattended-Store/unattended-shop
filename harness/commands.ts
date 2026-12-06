import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { EXTRAS } from "./installed";
import { parseArgs, type Command } from "./lib/args";
import { describeTrigger, loadHarness, RUNTIMES } from "./lib/job";
import { dayPeriod, weekPeriod, type Period } from "./lib/time";
import { checkLog } from "./tools/check-log";
import {
  allow,
  keyProblem,
  loadCore,
  loadSetup,
  LOCK_FILE,
  makeLock,
  setupStatus,
  signOff,
  SIGNOFF_FILE,
  SNAPSHOT_DIR,
  snapshotBuild,
  statusLines,
  upsertEnv,
  valueProblem,
  workerBrief,
} from "./tools/setup";
import {
  appendJournal,
  readJournal,
  syncJournal,
  type JournalLine,
} from "./tools/journal";

/*
 * Nothing above this line may load the shop's own code (anything under src/).
 * An agent job may edit some of those files, and may then run a command here
 * (`journal append`), or have the runner run one (`propose`), with the keys
 * and the network. So a command that needs the shop's code loads it itself,
 * when it runs, with `await import(...)`. tests/harness-trust-core.test.ts pins this.
 */
const env = process.env as Record<string, string | undefined>;

const NO_ADAPTER =
  "✗ This copy of the kit holds no adapter for an agent runtime, so there is no prompt to show.";

const validate: Command = {
  summary: "Check the config and every job file",
  run() {
    const harness = loadHarness();
    for (const error of harness.errors) console.error(`✗ ${error}`);
    if (harness.errors.length) {
      console.error(
        `\n${harness.errors.length} problem(s). Nothing should run until these are fixed.`,
      );
      return 1;
    }
    console.log(`✓ ${harness.jobs.length} job file(s) are valid.`);
    return 0;
  },
};

const list: Command = {
  summary: "List the jobs and when they run",
  run() {
    const harness = loadHarness();
    const runtime = EXTRAS?.runtimeName(harness.config.runtime);
    if (runtime) console.log(`Runtime: ${runtime}\n`);
    for (const job of harness.jobs)
      console.log(
        `${job.id.padEnd(20)} ${job.kind.padEnd(7)} ${(job.pack ?? "core").padEnd(17)} ${describeTrigger(job)}`,
      );
    return harness.errors.length ? 1 : 0;
  },
};

const show: Command = {
  summary:
    "Print the finished prompt for one agent job: show <job> [--runtime NAME]",
  run(argv) {
    const { options, positional } = parseArgs(argv);
    const harness = loadHarness();
    const job = harness.jobs.find(
      (candidate) => candidate.id === positional[0],
    );
    if (!job) {
      console.error(
        `No job called "${positional[0] ?? ""}". Try: npm run harness -- list`,
      );
      return 2;
    }
    const runtime = options.runtime ?? harness.config.runtime;
    if (!(RUNTIMES as readonly string[]).includes(runtime)) {
      console.error(`The runtime must be one of: ${RUNTIMES.join(", ")}`);
      return 2;
    }
    if (job.kind !== "agent") {
      console.log(job.body);
      return 0;
    }
    if (!EXTRAS) {
      console.error(NO_ADAPTER);
      return 1;
    }
    console.log(EXTRAS.prompt(runtime, harness, job));
    return 0;
  },
};

/** The period a command was asked about: --day or --week, in the shop's timezone. */
function periodFrom(
  options: Record<string, string>,
  zone: string,
  fallback: "day" | "week",
): Period {
  if (options.week) return weekPeriod(options.week, zone);
  if (options.day) return dayPeriod(options.day, zone);
  return fallback === "week"
    ? weekPeriod("last", zone)
    : dayPeriod("yesterday", zone);
}

const health: Command = {
  summary:
    "Check the live site, checkout, webhook and download: health [--url U] [--expect demo|test|live]",
  async run(argv) {
    const { options } = parseArgs(argv);
    const harness = loadHarness();
    const { healthLines, runHealth } = await import("./tools/health");
    const { DEFAULT_COUNTRY, products } = await import("../src/lib/catalog");
    const result = await runHealth({
      url: options.url ?? harness.config.shop.url,
      shopName: harness.config.shop.name,
      expectMode: options.expect,
      probe: { productId: products[0].id, size: products[0].sizes[0] },
      country: DEFAULT_COUNTRY,
      env,
      extra: EXTRAS?.health(harness) ?? [],
    });
    if (options.json) console.log(JSON.stringify(result, null, 2));
    else for (const line of healthLines(result)) console.log(line);
    // Record a line only when the result changes, so the journal shows when it broke and when it recovered.
    if (options.journal) {
      const dir = harness.config.journal.dir;
      const recent = readJournal(
        dir,
        new Date(Date.now() - 30 * 86_400_000),
        new Date(Date.now() + 60_000),
      )
        .filter((line) => line.job === "health-check")
        .pop();
      const run = result.ok ? "ok" : "failed";
      if (recent?.run !== run)
        appendJournal(dir, {
          at: new Date().toISOString(),
          job: "health-check",
          run,
          counts: {
            "checks.passed": result.checks.filter((item) => item.ok).length,
            "checks.failed": result.checks.filter((item) => !item.ok).length,
          },
          refs: [],
        });
    }
    return result.ok ? 0 : 1;
  },
};

const numbers: Command = {
  summary:
    "Fetch the figures for a period: numbers [--week last|2026-W47] [--day D] [--json]",
  async run(argv) {
    const { options } = parseArgs(argv);
    const harness = loadHarness();
    const { collectNumbers, numbersTable } = await import("./tools/numbers");
    const result = await collectNumbers(
      periodFrom(options, harness.config.shop.timezone, "week"),
      {
        env,
        journalDir: harness.config.journal.dir,
        repositoryHost: harness.config.repository.host,
      },
    );
    console.log(
      options.json ? JSON.stringify(result, null, 2) : numbersTable(result),
    );
    return 0;
  },
};

const summary: Command = {
  summary:
    "The facts the log job may write from, counts only: summary [--day yesterday|D]",
  async run(argv) {
    const { options } = parseArgs(argv);
    const harness = loadHarness();
    const { collectNumbers, summaryFacts } = await import("./tools/numbers");
    const result = await collectNumbers(
      periodFrom(options, harness.config.shop.timezone, "day"),
      {
        env,
        journalDir: harness.config.journal.dir,
        repositoryHost: harness.config.repository.host,
      },
    );
    console.log(
      JSON.stringify(
        { day: result.period.label, ...summaryFacts(result) },
        null,
        2,
      ),
    );
    return 0;
  },
};

const checkLogCommand: Command = {
  summary:
    "Check the shop log before proposing it: check-log [--base REF] [--by-job]",
  run(argv) {
    const { options } = parseArgs(argv);
    const harness = loadHarness();
    const file = harness.config.files.shop_log;
    const base =
      options.base ?? `origin/${harness.config.repository.main_branch}`;
    let previous: unknown = null;
    try {
      previous = JSON.parse(
        execFileSync("git", ["show", `${base}:${file}`], {
          encoding: "utf8",
          stdio: ["ignore", "pipe", "ignore"],
        }),
      );
    } catch {
      console.log(
        `Note: ${file} does not exist at ${base}, so entries are checked without comparing to history.`,
      );
    }
    let current: unknown;
    try {
      current = JSON.parse(readFileSync(path.resolve(file), "utf8"));
    } catch {
      console.error(`✗ ${file} is not valid JSON.`);
      return 1;
    }
    const errors = checkLog(current, previous, {
      jobIds: harness.jobs.map((job) => job.id),
      byJob: options["by-job"] === "true",
    });
    for (const error of errors) console.error(`✗ ${error}`);
    if (errors.length) {
      console.error("\nThe log was refused. Do not open a merge request.");
      return 1;
    }
    console.log("✓ The log passes.");
    return 0;
  },
};

/** "a=1,b=2" as named whole numbers. Anything else is refused by the journal check. */
const parseCounts = (text: string | undefined): Record<string, number> =>
  Object.fromEntries(
    (text ?? "")
      .split(",")
      .filter(Boolean)
      .map((pair) => {
        const [key, value] = pair.split("=");
        return [key.trim(), Number(value)];
      }),
  );

const journal: Command = {
  summary:
    "The private record of job runs: journal append --job J --run ok|failed|nothing-to-do [--counts a=1,b=2] [--refs mr:14] | read [--day D] | sync",
  run(argv) {
    const { options, positional } = parseArgs(argv);
    const harness = loadHarness();
    const dir = harness.config.journal.dir;
    if (positional[0] === "append") {
      const line: JournalLine = {
        at: new Date().toISOString(),
        job: options.job ?? "",
        run: (options.run ?? "") as JournalLine["run"],
        counts: parseCounts(options.counts),
        refs: (options.refs ?? "").split(",").filter(Boolean),
      };
      if (!harness.jobs.some((job) => job.id === line.job)) {
        console.error(`✗ "${line.job}" is not a job.`);
        return 2;
      }
      console.log(`Recorded in ${appendJournal(dir, line)}`);
      return 0;
    }
    if (positional[0] === "read") {
      const period = periodFrom(options, harness.config.shop.timezone, "day");
      for (const line of readJournal(dir, period.from, period.to))
        console.log(JSON.stringify(line));
      return 0;
    }
    if (positional[0] === "sync") {
      console.log(syncJournal(dir));
      return 0;
    }
    console.error("Use: journal append | read | sync");
    return 2;
  },
};

const orderLookup: Command = {
  summary:
    "What a customer bought and its status (status only): order-lookup --email ADDRESS",
  async run(argv) {
    const { options } = parseArgs(argv);
    const harness = loadHarness();
    const { lookupOrders } = await import("./tools/order-lookup");
    const result = await lookupOrders(
      options.email ?? "",
      harness.config.shop.timezone,
      env,
    );
    console.log(JSON.stringify(result, null, 2));
    return result.available ? 0 : 1;
  },
};

const licence: Command = {
  summary:
    "Re-issue a buyer's licence link (owner only, needs KIT_LICENCE_SECRET): licence --session cs_...",
  async run(argv) {
    const { options } = parseArgs(argv);
    const harness = loadHarness();
    const { KIT } = await import("../src/lib/kit");
    const { downloadPath, licenceReady, mintLicence } =
      await import("../src/lib/licence");
    const { isSessionId } = await import("../src/lib/stripe");
    const session = options.session ?? "";
    if (!isSessionId(session)) {
      console.error("✗ Give the Stripe Checkout Session id: --session cs_...");
      return 2;
    }
    if (!licenceReady(env)) {
      console.error(
        "✗ KIT_LICENCE_SECRET is not set here. It must be the same value as on the live site.",
      );
      return 1;
    }
    const key = mintLicence({ session, sku: KIT.id, demo: false }, env);
    console.log(
      "Confirm in Stripe that this payment is paid and not refunded before sending.\n",
    );
    console.log(`${harness.config.shop.url}${downloadPath(key)}`);
    return 0;
  },
};

const doctor: Command = {
  summary:
    "Test each connection and print pass or fail. Reads only; prints no keys.",
  async run() {
    const harness = loadHarness();
    const { doctorLines, runDoctor } = await import("./tools/doctor");
    const rows = await runDoctor({
      env,
      harness,
      adapter: EXTRAS?.mail(harness),
      extra: EXTRAS?.doctor(harness) ?? [],
    });
    for (const line of doctorLines(rows)) console.log(line);
    return rows.some((row) => row.status === "fail") ? 1 : 0;
  },
};

const syncOrdersCommand: Command = {
  summary:
    "Rebuild the database copy of customers and orders from Stripe and Printful: sync-orders [--dry-run]",
  async run(argv) {
    const { options } = parseArgs(argv);
    const { syncOrders } = await import("./tools/sync-orders");
    const result = await syncOrders(env, {
      dryRun: options["dry-run"] === "true",
    });
    if (!result.available) {
      console.error(`✗ Nothing was written: ${result.reason}.`);
      return 1;
    }
    const report = result.value;
    // Counts only. No customer or order is ever printed.
    console.log(
      `${report.orders} paid order(s) from ${report.customers} customer(s); ${report.skipped} skipped (no email address).`,
    );
    if (options["dry-run"] === "true") {
      console.log("Dry run: nothing was written.");
      return 0;
    }
    console.log(`${report.written} written, ${report.failed} failed.`);
    if (report.failed) console.error(`✗ First failure: ${report.reason}.`);
    return report.failed ? 1 : 0;
  },
};

/** True when a person is at the keyboard. An agent's shell, a pipe and a pipeline are not. */
const atTerminal = () =>
  Boolean(process.stdin.isTTY && process.stdout.isTTY) && !process.env.CI;

/** Reads one line without showing it. Only ever called at a terminal. */
function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    let typed = "";
    process.stdout.write(prompt);
    input.setRawMode(true);
    input.resume();
    input.setEncoding("utf8");
    const finish = (error?: Error) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener("data", onData);
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(typed);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u0003") return finish(new Error("stopped"));
        if (char === "\u007f" || char === "\b") typed = typed.slice(0, -1);
        else typed += char;
      }
    };
    input.on("data", onData);
  });
}

const ENV_LOCAL = ".env.local";

const setup: Command = {
  summary:
    "Where setup stands: setup [status|next|brief LAYER|snapshot|signoff KEY|allow THING|key NAME|lock] [--json]",
  async run(argv) {
    const { options, positional } = parseArgs(argv);
    const action = positional[0] ?? "status";
    const loaded = loadSetup(".");
    if (action === "status" || action === "next") {
      const status = setupStatus(loaded, { env });
      if (options.json) console.log(JSON.stringify(status, null, 2));
      else if (action === "next") {
        const next = status.layers.find((layer) => layer.next);
        if (!next)
          console.log("Nothing is next: every layer is done or blocked.");
        else
          console.log(
            `${readFileSync(next.file, "utf8").trim()}\n\n---\nNot done yet:\n${next.checks
              .filter((check) => !check.pass)
              .map((check) => `  ${check.detail}`)
              .join("\n")}`,
          );
      } else for (const line of statusLines(status)) console.log(line);
      for (const error of status.errors) console.error(`✗ ${error}`);
      const changed = status.coreChanged;
      if (changed.length) {
        console.error(
          `\n✗ ${changed.length} core file(s) differ from the kit. Setup does not change the core. Put them back, or ask the owner.`,
        );
        for (const file of changed) console.error(`    ${file}`);
      }
      return status.errors.length || changed.length ? 1 : 0;
    }
    if (action === "snapshot") {
      const pages = snapshotBuild(".");
      if (!pages.length) {
        console.error("✗ Nothing is built yet. Run `npm run build` first.");
        return 1;
      }
      mkdirSync(SNAPSHOT_DIR, { recursive: true });
      for (const page of pages)
        writeFileSync(path.join(SNAPSHOT_DIR, page.name), page.html);
      console.log(
        `✓ ${pages.length} pages written to ${SNAPSHOT_DIR}/, each a single file that opens with no site running. They are pictures to look at: the bag and the checkout do nothing in them.`,
      );
      return 0;
    }
    if (action === "brief") {
      const harness = loadHarness();
      const runtime = harness.config.runtime;
      const result = workerBrief(loaded, positional[1] ?? "", {
        env,
        models: EXTRAS?.models(harness) ?? {},
        runtime: EXTRAS?.runtimeName(runtime) ?? runtime,
      });
      if ("error" in result) {
        console.error(`✗ ${result.error}`);
        return 2;
      }
      console.log(result.brief);
      return 0;
    }
    // Everything below is the owner's own act, so it needs a person at a terminal.
    if (!["signoff", "key", "allow", "lock"].includes(action)) {
      console.error(`Unknown: setup ${action}`);
      return 2;
    }
    if (!atTerminal()) {
      console.error(
        `✗ "setup ${action}" is the owner's own step and only works typed by a person in a terminal. An agent must not do it for them, and must not write ${SIGNOFF_FILE} or ${LOCK_FILE} itself.`,
      );
      return 2;
    }
    if (action === "lock") {
      const lock = makeLock(".", loadCore("."));
      writeFileSync(LOCK_FILE, `${JSON.stringify(lock, null, 2)}\n`);
      console.log(
        `✓ ${Object.keys(lock).length} core files recorded in ${LOCK_FILE}. From now on these are what setup compares against.`,
      );
      return 0;
    }
    if (action === "signoff" || action === "allow") {
      const key = positional[1] ?? "";
      const current = existsSync(SIGNOFF_FILE)
        ? JSON.parse(readFileSync(SIGNOFF_FILE, "utf8"))
        : {};
      const today = new Date().toISOString().slice(0, 10);
      const result =
        action === "allow"
          ? allow(current, key, ".", today)
          : signOff(current, key, loaded, today);
      if ("error" in result) {
        console.error(`✗ ${result.error}`);
        return 2;
      }
      writeFileSync(SIGNOFF_FILE, `${JSON.stringify(result.next, null, 2)}\n`);
      console.log(
        action === "allow"
          ? `✓ Allowed: setup may set up the ${key} for you, with the commands in setup/commands.json and no others.`
          : `✓ Signed off: ${key}.`,
      );
      return 0;
    }
    const name = positional[1] ?? "";
    const refused = keyProblem(name, readFileSync(".env.example", "utf8"));
    if (refused) {
      console.error(`✗ ${refused}`);
      return 2;
    }
    const typed = await readHidden(`${name} (typing is hidden): `);
    const bad = valueProblem(typed);
    if (bad) {
      console.error(`✗ Not stored: ${bad}`);
      return 1;
    }
    const before = existsSync(ENV_LOCAL) ? readFileSync(ENV_LOCAL, "utf8") : "";
    writeFileSync(ENV_LOCAL, upsertEnv(before, name, typed), { mode: 0o600 });
    chmodSync(ENV_LOCAL, 0o600);
    console.log(
      `✓ ${name} is stored in ${ENV_LOCAL} on this machine. It was not shown and was not sent anywhere.\n  Test it: npm run harness -- doctor`,
    );
    return 0;
  },
};

export const commands: Record<string, Command> = {
  setup,
  doctor,
  ...EXTRAS?.commands,
  "sync-orders": syncOrdersCommand,
  licence,
  validate,
  list,
  show,
  health,
  numbers,
  summary,
  "check-log": checkLogCommand,
  journal,
  "order-lookup": orderLookup,
};
