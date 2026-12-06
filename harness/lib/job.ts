import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

/**
 * The job file: one plain file per job, `<id>.job.md`.
 *
 * The top block (between two `---` lines) holds the settings. The rest is the
 * prompt in plain English, or a description for jobs that use no agent. The
 * file names what a job may do in the harness's own words; an adapter
 * (harness/adapters/) translates those into a runtime's tool names.
 *
 * Everything here is deliberately strict. A job file that is ambiguous about
 * what it may do is rejected, not interpreted.
 */

/** What a job may be allowed to do, and whether the permission takes a list. */
export const CAPABILITIES = {
  "repo.read": "plain",
  "repo.write": "paths",
  "repo.propose": "plain",
  run: "commands",
  "mail.read": "plain",
  "mail.draft": "plain",
  "mail.label": "plain",
  "journal.append": "plain",
  "notify.owner": "plain",
  "site.fetch": "plain",
  "payments.read": "plain",
  "printer.read": "plain",
  "printer.draft": "plain",
  "download.serve": "plain",
} as const;
export type Capability = keyof typeof CAPABILITIES;

/** The agent runtimes the jobs can be exported for. Each has a folder under adapters/. */
export const RUNTIMES = ["claude-code", "codex"] as const;
export type Runtime = (typeof RUNTIMES)[number];

/** Things no agent job may do in version one. Each must be listed under `never`. */
export const AGENT_NEVER = ["merge", "send", "refund", "move-money"] as const;

export type Permission = { capability: Capability; values: string[] };
export type JobKind = "agent" | "script" | "code";

export type Job = {
  id: string;
  name: string;
  version: number;
  kind: JobKind;
  /** The pack this job belongs to; undefined for core jobs. */
  pack?: string;
  /** Path of the job file relative to the harness folder. */
  file: string;
  trigger: {
    schedule?: string;
    timezone?: string;
    manual: boolean;
    event?: string;
  };
  reads: string[];
  may: Permission[];
  approval: { alone: string[]; owner: string[]; never: string[] };
  limits?: { turns: number; minutes: number; model: string };
  onFailure: "stop-and-report";
  includes: string[];
  /** Script jobs: the harness command. Code jobs: the source file that does the work. */
  entry?: string;
  /** The prompt (agent jobs) or description (script and code jobs). */
  body: string;
};

export type HarnessConfig = {
  shop: Record<string, string>;
  owner: Record<string, string>;
  runtime: string;
  repository: Record<string, string>;
  packs: string[];
  journal: { dir: string };
  files: Record<string, string>;
};

export type ParseContext = {
  /** Path of the file relative to the harness folder, e.g. "jobs/shop-log.job.md". */
  file: string;
  /** The harness folder, for checking that included files exist. Omit to skip that check. */
  root?: string;
  /** For checking {{placeholders}}. Omit to skip that check. */
  config?: HarnessConfig;
  pack?: string;
};

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const CRON_FIELD =
  /^(?:\*|\d+(?:-\d+)?)(?:\/\d+)?(?:,(?:\*|\d+(?:-\d+)?)(?:\/\d+)?)*$/;
const MODELS = ["small", "standard", "large"];

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const stringList = (value: unknown): string[] | null =>
  Array.isArray(value) &&
  value.every((item) => typeof item === "string" && item.trim())
    ? (value as string[]).map((item) => item.trim())
    : null;

/** Splits a job file into its settings block and its body. */
export function splitJobFile(text: string): { head: string; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) throw new Error("no settings block between two --- lines");
  return { head: match[1], body: match[2].trim() };
}

function validTimezone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Looks up "shop.name" in the config; undefined when there is no such value. */
export function lookup(config: HarnessConfig, key: string): string | undefined {
  let value: unknown = config;
  for (const part of key.split(".")) {
    if (!isObject(value)) return undefined;
    value = value[part];
  }
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : undefined;
}

export const placeholders = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((match) => match[1]),
  ),
];

/** Replaces every {{placeholder}}. Throws on one the config cannot fill. */
export function fill(text: string, config: HarnessConfig): string {
  return text.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key: string) => {
    const value = lookup(config, key);
    if (value === undefined) throw new Error(`unknown placeholder {{${key}}}`);
    return value;
  });
}

/**
 * Reads one job file and returns the job, or every reason it is not valid.
 * Nothing is defaulted silently: a missing section is an error.
 */
export function parseJobFile(
  text: string,
  context: ParseContext,
): { job?: Job; errors: string[] } {
  const errors: string[] = [];
  const fail = (message: string) => {
    errors.push(message);
  };
  let head: unknown;
  let body = "";
  try {
    const parts = splitJobFile(text);
    body = parts.body;
    head = parseYaml(parts.head);
  } catch (error) {
    return { errors: [`cannot read settings: ${(error as Error).message}`] };
  }
  if (!isObject(head))
    return { errors: ["settings block is not a list of settings"] };

  const known = new Set([
    "id",
    "name",
    "version",
    "kind",
    "trigger",
    "reads",
    "may",
    "approval",
    "limits",
    "on_failure",
    "includes",
    "entry",
  ]);
  for (const key of Object.keys(head))
    if (!known.has(key)) fail(`unknown setting "${key}"`);

  const id = typeof head.id === "string" ? head.id : "";
  if (!ID.test(id)) fail("id must be lower-case words joined by hyphens");
  else if (path.basename(context.file) !== `${id}.job.md`)
    fail(`file must be named ${id}.job.md to match its id`);

  const name = typeof head.name === "string" ? head.name.trim() : "";
  if (!name) fail("name is missing");

  const version = head.version;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1)
    fail("version must be a whole number, 1 or more");

  const kind = head.kind as JobKind;
  if (!["agent", "script", "code"].includes(kind))
    fail("kind must be agent, script or code");

  // --- trigger ---
  const trigger: Job["trigger"] = { manual: false };
  if (!isObject(head.trigger)) fail("trigger is missing");
  else {
    const t = head.trigger;
    for (const key of Object.keys(t))
      if (!["schedule", "timezone", "manual", "event"].includes(key))
        fail(`unknown trigger setting "${key}"`);
    if (t.manual !== undefined && typeof t.manual !== "boolean")
      fail("trigger.manual must be true or false");
    trigger.manual = t.manual === true;
    if (t.schedule !== undefined) {
      const fields =
        typeof t.schedule === "string" ? t.schedule.trim().split(/\s+/) : [];
      if (
        fields.length !== 5 ||
        !fields.every((field) => CRON_FIELD.test(field))
      )
        fail("trigger.schedule must be a five-field cron expression");
      else {
        trigger.schedule = fields.join(" ");
        // Agent runtimes will not run a job more often than hourly.
        if (kind === "agent" && !/^\d+$/.test(fields[0]))
          fail(
            "an agent job may run hourly at most: the minute must be one number",
          );
      }
      // "shop" means the shop's own timezone, so job files are the same for every shop.
      const zone =
        t.timezone === "shop" && context.config
          ? context.config.shop.timezone
          : t.timezone;
      if (typeof zone !== "string" || !validTimezone(zone))
        fail(
          "trigger.timezone must be a real timezone such as Pacific/Auckland",
        );
      else trigger.timezone = zone;
    }
    if (t.event !== undefined) {
      if (typeof t.event !== "string" || !/^[a-z][a-z0-9._-]+$/.test(t.event))
        fail(
          "trigger.event must be a name such as stripe.checkout.session.completed",
        );
      else trigger.event = t.event;
    }
    if (!trigger.schedule && !trigger.event && !trigger.manual)
      fail("trigger needs a schedule, an event or manual: true");
    if (kind === "agent" && trigger.event)
      fail("agent jobs cannot be started by an event in version one");
  }

  const reads = head.reads === undefined ? [] : stringList(head.reads);
  if (!reads) fail("reads must be a list of names");

  // --- may ---
  const may: Permission[] = [];
  if (!Array.isArray(head.may) || !head.may.length)
    fail("may is missing: list what the job is allowed to use");
  else
    for (const entry of head.may) {
      let capability = "";
      let values: string[] | null = [];
      if (typeof entry === "string") capability = entry;
      else if (isObject(entry) && Object.keys(entry).length === 1) {
        capability = Object.keys(entry)[0];
        values = stringList(entry[capability]);
      } else {
        fail("each may entry is a name, or a name with a list");
        continue;
      }
      const shape = CAPABILITIES[capability as Capability];
      if (!shape) {
        fail(`unknown permission "${capability}"`);
        continue;
      }
      if (shape === "plain" && typeof entry !== "string")
        fail(`${capability} takes no list`);
      else if (shape !== "plain" && (!values || !values.length))
        fail(`${capability} needs a list of ${shape}`);
      else if (may.some((p) => p.capability === capability))
        fail(`${capability} is listed twice`);
      else {
        if (shape === "paths")
          for (const value of values ?? [])
            if (value.startsWith("/") || value.split("/").includes(".."))
              fail(
                `${capability}: "${value}" must be a path inside the repository`,
              );
        may.push({
          capability: capability as Capability,
          values: values ?? [],
        });
      }
    }

  // --- approval ---
  const approval = {
    alone: [] as string[],
    owner: [] as string[],
    never: [] as string[],
  };
  if (!isObject(head.approval))
    fail(
      "approval is missing: say what the job does alone, what needs the owner, and what it never does",
    );
  else {
    for (const key of ["alone", "owner", "never"] as const) {
      const list = stringList(head.approval[key]);
      if (!list)
        fail(`approval.${key} must be a list (it may be empty only for owner)`);
      else approval[key] = list;
    }
    if (!approval.alone.length) fail("approval.alone is empty");
    if (!approval.never.length) fail("approval.never is empty");
    for (const item of approval.never) {
      if (approval.alone.includes(item))
        fail(`"${item}" is under both alone and never`);
      if (approval.owner.includes(item))
        fail(`"${item}" is under both owner and never`);
      if (may.some((p) => p.capability === item))
        fail(`"${item}" is under never but also allowed under may`);
    }
    for (const item of approval.owner)
      if (approval.alone.includes(item))
        fail(`"${item}" is under both alone and owner`);
    if (kind === "agent")
      for (const item of AGENT_NEVER)
        if (!approval.never.includes(item))
          fail(`an agent job must list "${item}" under never`);
  }

  // --- limits, failure, includes, entry, body ---
  let limits: Job["limits"];
  if (kind === "agent") {
    const l = head.limits;
    if (
      !isObject(l) ||
      typeof l.turns !== "number" ||
      typeof l.minutes !== "number" ||
      typeof l.model !== "string" ||
      l.turns < 1 ||
      l.turns > 200 ||
      l.minutes < 1 ||
      l.minutes > 60 ||
      !MODELS.includes(l.model)
    )
      fail(
        "an agent job needs limits: turns (1-200), minutes (1-60), model (small, standard or large)",
      );
    else limits = { turns: l.turns, minutes: l.minutes, model: l.model };
  } else if (head.limits !== undefined) fail("only agent jobs have limits");

  if (head.on_failure !== "stop-and-report")
    fail('on_failure must be "stop-and-report"');

  const includes = head.includes === undefined ? [] : stringList(head.includes);
  if (!includes) fail("includes must be a list of files");
  else if (kind !== "agent" && includes.length)
    fail("only agent jobs include prompt files");
  else if (context.root)
    for (const file of includes)
      if (file.includes("..") || !existsSync(path.join(context.root, file)))
        fail(`included file not found: ${file}`);

  const entry = typeof head.entry === "string" ? head.entry.trim() : undefined;
  if (kind === "agent" && entry)
    fail("an agent job has a prompt, not an entry");
  if (kind !== "agent" && !entry)
    fail("a script or code job needs an entry: the command or the source file");
  if (
    kind === "script" &&
    entry &&
    !/^harness [a-z][a-z-]*( [\w./:=-]+)*$/.test(entry)
  )
    fail('a script entry must be a harness command such as "harness health"');

  // A code job must point at a file that exists, so the list of jobs cannot drift from the code.
  if (kind === "code" && entry && context.root) {
    if (
      entry.includes("..") ||
      !existsSync(path.join(context.root, "..", entry))
    )
      fail(`entry not found: ${entry}`);
  }

  if (!body)
    fail(kind === "agent" ? "the prompt is empty" : "the description is empty");
  if (context.config)
    for (const key of placeholders(body))
      if (lookup(context.config, key) === undefined)
        fail(`unknown placeholder {{${key}}}`);

  if (errors.length) return { errors };
  return {
    errors,
    job: {
      id,
      name,
      version: version as number,
      kind,
      pack: context.pack,
      file: context.file,
      trigger,
      reads: reads ?? [],
      may,
      approval,
      limits,
      onFailure: "stop-and-report",
      includes: includes ?? [],
      entry,
      body,
    },
  };
}

/** The parts of shop.config.json the harness reads: who the shop is. */
type ShopFile = {
  name: string;
  domain: string;
  host: string;
  email: string;
  timezone: string;
  currency: string;
  sells: string;
  shipsTo: string;
};

/** harness/harness.config.json: how the jobs are run. The site never reads it. */
type HarnessFile = {
  ownerTitle: string;
  runtime: string;
  repository: { host: string; mainBranch: string; proposalPrefix: string };
  packs: string[];
  journalDir: string;
  files: { shopLog: string; reports: string };
};

/**
 * The shop's facts in the shape the job files read them, under the same
 * {{...}} names as before.
 */
export function configFrom(shop: ShopFile, h: HarnessFile): HarnessConfig {
  return {
    shop: {
      name: shop.name,
      domain: shop.domain,
      url: `https://${shop.host}`,
      support_address: shop.email,
      timezone: shop.timezone,
      currency: shop.currency,
      sells: shop.sells,
      ships_to: shop.shipsTo,
    },
    owner: { title: h.ownerTitle },
    runtime: h.runtime,
    repository: {
      host: h.repository.host,
      main_branch: h.repository.mainBranch,
      proposal_prefix: h.repository.proposalPrefix,
    },
    packs: [...h.packs],
    journal: { dir: h.journalDir },
    files: { shop_log: h.files.shopLog, reports: h.files.reports },
  };
}

/** Who the shop is, for the site and the harness alike. Beside the harness folder. */
export const SHOP_CONFIG = "shop.config.json";
/**
 * How the jobs are run: runtime, repository, packs. Kept apart from the
 * shop's own file because the site builds that one into its pages, and none
 * of this belongs in a visitor's browser. Each fact is in one file only.
 */
export const HARNESS_CONFIG = "harness.config.json";

/**
 * Reads both files as data. Neither is ever run as code: the owner, and an
 * agent setting the shop up, may edit them, and what the harness runs with
 * its keys must come only from code under harness/.
 */
export function loadConfig(root: string): HarnessConfig {
  // `root` is the folder holding harness.config.json; the shop's own file
  // is beside that folder.
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(file, "utf8"));
  const shop = read(path.resolve(root, "..", SHOP_CONFIG));
  const harness = read(path.join(root, HARNESS_CONFIG));
  if (!isObject(shop) || typeof shop.name !== "string")
    throw new Error(`${SHOP_CONFIG} is missing the shop's name`);
  if (
    !isObject(harness) ||
    !Array.isArray(harness.packs) ||
    !isObject(harness.repository) ||
    !isObject(harness.files)
  )
    throw new Error(
      `harness/${HARNESS_CONFIG} is missing its packs, repository or files`,
    );
  return configFrom(shop as ShopFile, harness as HarnessFile);
}

export type Harness = {
  root: string;
  config: HarnessConfig;
  jobs: Job[];
  /** One line per problem, each starting with the file it is about. */
  errors: string[];
};

const jobFiles = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((file) => file.endsWith(".job.md"))
        .sort()
    : [];

/** Reads the config, the core jobs and the jobs of every pack that is switched on. */
export function loadHarness(root = "harness", configRoot = root): Harness {
  // The jobs always come from `root`. A test may read the two config files
  // from a fixture shop's folder instead, and nothing else does.
  const config = loadConfig(configRoot);
  const jobs: Job[] = [];
  const errors: string[] = [];
  if (!(RUNTIMES as readonly string[]).includes(config.runtime))
    errors.push(
      `harness/${HARNESS_CONFIG}: runtime must be one of ${RUNTIMES.join(", ")}`,
    );
  const sources: { dir: string; pack?: string }[] = [{ dir: "jobs" }];
  for (const pack of config.packs) {
    if (!existsSync(path.join(root, "packs", pack, "pack.yaml")))
      errors.push(`packs/${pack}: pack.yaml not found`);
    sources.push({ dir: path.join("packs", pack, "jobs"), pack });
  }
  for (const source of sources)
    for (const name of jobFiles(path.join(root, source.dir))) {
      const file = path.join(source.dir, name);
      const result = parseJobFile(readFileSync(path.join(root, file), "utf8"), {
        file,
        root,
        config,
        pack: source.pack,
      });
      for (const error of result.errors) errors.push(`${file}: ${error}`);
      if (result.job) {
        if (jobs.some((job) => job.id === result.job!.id))
          errors.push(
            `${file}: another job already has the id ${result.job.id}`,
          );
        else jobs.push(result.job);
      }
    }
  return { root, config, jobs, errors };
}

/** Extra prompt text that switched-on packs add to a core job. */
export function fragments(harness: Harness, job: Job): string[] {
  return harness.config.packs
    .map((pack) =>
      path.join(harness.root, "packs", pack, "fragments", `${job.id}.md`),
    )
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, "utf8").trim());
}

/**
 * The finished prompt for an agent job: shared files first, then the job's own
 * text, then whatever the packs add, with every placeholder filled in.
 */
export function renderPrompt(harness: Harness, job: Job): string {
  const parts = [
    ...job.includes.map((file) =>
      readFileSync(path.join(harness.root, file), "utf8").trim(),
    ),
    job.body,
    ...fragments(harness, job),
  ];
  return fill(parts.join("\n\n"), harness.config) + "\n";
}

/** A short human description of when a job runs. */
export function describeTrigger(job: Job): string {
  const parts: string[] = [];
  if (job.trigger.schedule)
    parts.push(`${job.trigger.schedule} (${job.trigger.timezone})`);
  if (job.trigger.event) parts.push(`on ${job.trigger.event}`);
  if (job.trigger.manual) parts.push("by hand");
  return parts.join(", ");
}
