import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { splitJobFile } from "../lib/job";

/**
 * Setup: which layers of the shop are built, worked out from what is really
 * there. No agent is involved and nothing is fetched.
 *
 * A layer is one file under setup/layers/. Its settings block says what it
 * needs first, which files are open to whoever builds it, which size of model
 * it wants, and the checks that prove it done. The rest is the guide.
 *
 * State is never kept. Every check looks at a file, at whether a setting is
 * present, or at the owner's sign-off file (setup/signoff.json), which holds
 * only what no script can see for itself. A key's value is never read into a
 * result, a message or the output: a setting is "set" or "not set".
 *
 * Everything here reads files as text or data. It runs none of the shop's
 * code, so a layer an agent has just written cannot run with the keys.
 */
type Env = Record<string, string | undefined>;

export const MODEL_SIZES = ["none", "small", "standard", "large"] as const;
export const WHO = ["agent", "owner", "script"] as const;

export type LayerCheck = { check: string; when?: string };
export type Layer = {
  id: string;
  order: number;
  title: string;
  who: (typeof WHO)[number];
  model: (typeof MODEL_SIZES)[number];
  optional: boolean;
  needs: string[];
  /** Files and folders whoever builds this layer may change. */
  open: string[];
  checks: LayerCheck[];
  /** Pages the owner should look at before signing this layer off. */
  look: string[];
  /** Path of the guide, relative to the project. */
  file: string;
  body: string;
};

export type CoreList = { core: string[]; except: string[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((item) => typeof item === "string")
    ? (value as string[])
    : null;
const posix = (file: string) => file.split(path.sep).join("/");

/** True when `file` is `entry`, or inside it when `entry` ends in "/". */
const covers = (entry: string, file: string) =>
  entry.endsWith("/")
    ? file === entry.slice(0, -1) || file.startsWith(entry)
    : file === entry;

export function loadCore(root: string): CoreList {
  const raw: unknown = JSON.parse(
    readFileSync(path.join(root, "setup", "core.json"), "utf8"),
  );
  const core = isObject(raw) ? strings(raw.core) : null;
  const except = isObject(raw) ? strings(raw.except) : null;
  if (!core || !except)
    throw new Error("setup/core.json needs a core list and an except list");
  return { core, except };
}

/** Whether a file, or a folder named in a layer's `open` list, is core. */
export const isCore = (file: string, list: CoreList) =>
  list.core.some((entry) => covers(entry, file)) &&
  !list.except.some((entry) => covers(entry, file));

const clean = (file: string) => file.replace(/\/+$/, "");

/**
 * Whether opening this path would open something core: the path is core
 * itself, or it is a folder with a core file somewhere inside it.
 */
export const opensCore = (target: string, list: CoreList) =>
  isCore(target, list) ||
  list.core.some((entry) => clean(entry).startsWith(`${clean(target)}/`));

/** Every core file that exists, in a fixed order. */
export function coreFiles(root: string, list: CoreList): string[] {
  const found: string[] = [];
  const walk = (relative: string) => {
    const full = path.join(root, relative);
    if (!existsSync(full)) return;
    if (statSync(full).isDirectory()) {
      for (const name of readdirSync(full).sort())
        if (!name.startsWith(".")) walk(posix(path.join(relative, name)));
    } else if (isCore(relative, list)) found.push(relative);
  };
  for (const entry of list.core) walk(entry.replace(/\/$/, ""));
  return [...new Set(found)].sort();
}

const digest = (file: string) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");

export type Lock = Record<string, string>;

/** A checksum of each core file, as the kit shipped it. */
export const makeLock = (root: string, list: CoreList): Lock =>
  Object.fromEntries(
    coreFiles(root, list).map((file) => [file, digest(path.join(root, file))]),
  );

export const LOCK_FILE = "setup/core.lock";

/**
 * Core files that differ from the lock: changed, missing, or added where
 * the lock names a folder. Null when there is no lock, which is the shop the
 * kit is built from, where the core is still being written.
 */
export function coreChanges(root: string, list: CoreList): string[] | null {
  const file = path.join(root, LOCK_FILE);
  if (!existsSync(file)) return null;
  const lock: unknown = JSON.parse(readFileSync(file, "utf8"));
  if (!isObject(lock)) throw new Error(`${LOCK_FILE} is not a list of files`);
  const now = makeLock(root, list);
  const changed: string[] = [];
  for (const [name, sum] of Object.entries(lock))
    if (now[name] !== sum)
      changed.push(`${name} (${name in now ? "changed" : "missing"})`);
  for (const name of Object.keys(now))
    if (!(name in lock)) changed.push(`${name} (added)`);
  return changed.sort();
}

/** Reads one layer guide. Strict, like a job file: an unclear guide is refused. */
export function parseLayer(
  text: string,
  file: string,
): { layer?: Layer; errors: string[] } {
  const errors: string[] = [];
  let head: unknown;
  let body = "";
  try {
    const split = splitJobFile(text);
    head = parseYaml(split.head);
    body = split.body;
  } catch (error) {
    return { errors: [error instanceof Error ? error.message : String(error)] };
  }
  if (!isObject(head)) return { errors: ["the settings block is empty"] };
  const fail = (message: string) => void errors.push(message);
  const { id, order, title, who, model } = head;
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id))
    fail("id must be lowercase words joined by hyphens");
  if (typeof order !== "number" || !Number.isInteger(order) || order < 1)
    fail("order must be a whole number from 1");
  if (typeof title !== "string" || !title.trim()) fail("title is missing");
  if (!(WHO as readonly unknown[]).includes(who))
    fail(`who must be one of ${WHO.join(", ")}`);
  if (!(MODEL_SIZES as readonly unknown[]).includes(model))
    fail(`model must be one of ${MODEL_SIZES.join(", ")}`);
  const needs = strings(head.needs);
  const open = strings(head.open);
  if (!needs) fail("needs must be a list of layer ids");
  if (!open) fail("open must be a list of paths");
  const checks: LayerCheck[] = [];
  if (!Array.isArray(head.checks) || !head.checks.length)
    fail("checks must list at least one check");
  else
    for (const entry of head.checks) {
      if (typeof entry === "string") checks.push({ check: entry });
      else if (
        isObject(entry) &&
        typeof entry.check === "string" &&
        typeof entry.when === "string"
      )
        checks.push({ check: entry.check, when: entry.when });
      else fail("a check is a name, or { check, when }");
    }
  for (const { check, when } of checks) {
    if (!checkKind(check)) fail(`unknown check "${check}"`);
    if (when !== undefined && !/^(provider|pack):[a-z-]+$/.test(when))
      fail(`unknown condition "${when}"`);
  }
  const look = head.look === undefined ? [] : strings(head.look);
  if (!look || look.some((entry) => !/^\/[A-Za-z0-9/_{}-]*$/.test(entry)))
    fail("look must be a list of page addresses starting with /");
  if (!body.trim()) fail("the guide has no text");
  if (errors.length) return { errors };
  return {
    errors,
    layer: {
      id: id as string,
      order: order as number,
      title: title as string,
      who: who as Layer["who"],
      model: model as Layer["model"],
      optional: head.optional === true,
      needs: needs!,
      open: open!,
      checks,
      look: look!,
      file,
      body,
    },
  };
}

const CONFIG_CHECKS = [
  "config.not-sample",
  "config.valid",
  "config.shipping",
  "config.provider",
  "core.intact",
] as const;

/** The kind of a check name, or null when it is not one. */
export function checkKind(
  name: string,
): "builtin" | "env" | "signoff" | "exists" | "absent" | null {
  if ((CONFIG_CHECKS as readonly string[]).includes(name)) return "builtin";
  if (/^env:[A-Z][A-Z0-9_]*(\|[A-Z][A-Z0-9_]*)*$/.test(name)) return "env";
  if (/^signoff:[a-z][a-z0-9-]*$/.test(name)) return "signoff";
  if (/^exists:[^|]+$/.test(name)) return "exists";
  if (/^absent:[^|]+\|.+$/.test(name)) return "absent";
  return null;
}

export type Setup = { root: string; layers: Layer[]; errors: string[] };

/** Files only the owner's own commands write. No layer may open them. */
const OWNERS_FILES = ["setup/signoff.json", "setup/core.lock"];

/** Reads every layer guide and checks they fit together. */
export function loadSetup(root = "."): Setup {
  const dir = path.join(root, "setup", "layers");
  const layers: Layer[] = [];
  const errors: string[] = [];
  const core = loadCore(root);
  for (const name of existsSync(dir) ? readdirSync(dir).sort() : []) {
    if (!name.endsWith(".md")) continue;
    const file = `setup/layers/${name}`;
    const result = parseLayer(readFileSync(path.join(dir, name), "utf8"), file);
    for (const error of result.errors) errors.push(`${file}: ${error}`);
    if (!result.layer) continue;
    if (layers.some((layer) => layer.id === result.layer!.id))
      errors.push(`${file}: another layer already has this id`);
    else layers.push(result.layer);
  }
  layers.sort((a, b) => a.order - b.order);
  const ids = new Set(layers.map((layer) => layer.id));
  // A need or an open path that ends in "?" names a part this copy of the
  // kit may not hold: the paid kit adds it. Where the part is here it counts
  // exactly as any other; where it is not, it is left out.
  for (const layer of layers) {
    layer.needs = layer.needs
      .filter((need) => !need.endsWith("?") || ids.has(need.slice(0, -1)))
      .map((need) => need.replace(/\?$/, ""));
    layer.open = layer.open
      .filter(
        (target) =>
          !target.endsWith("?") ||
          existsSync(path.join(root, target.slice(0, -1))),
      )
      .map((target) => target.replace(/\?$/, ""));
  }
  for (const layer of layers) {
    for (const need of layer.needs) {
      if (!ids.has(need)) errors.push(`${layer.file}: needs unknown "${need}"`);
      const other = layers.find((candidate) => candidate.id === need);
      if (other && other.order >= layer.order)
        errors.push(`${layer.file}: needs "${need}", which comes after it`);
    }
    for (const target of layer.open) {
      if (
        !target.trim() ||
        path.isAbsolute(target) ||
        target.split("/").some((part) => part === ".." || part === ".")
      ) {
        errors.push(
          `${layer.file}: open path "${target}" is not a path inside the project`,
        );
        continue;
      }
      if (!existsSync(path.join(root, target)))
        errors.push(`${layer.file}: open path ${target} does not exist`);
      // A layer can never be handed a core file to change, nor a folder
      // that has one inside it.
      if (opensCore(target, core))
        errors.push(`${layer.file}: ${target} is core and cannot be open`);
      // The owner's record and the lock are nobody's to build.
      if (
        OWNERS_FILES.some(
          (file) => covers(`${clean(target)}/`, file) || clean(target) === file,
        )
      )
        errors.push(
          `${layer.file}: ${target} holds the owner's own record and cannot be open`,
        );
    }
    // A layer nobody builds with a model has nothing open to build.
    if (layer.model === "none" && layer.open.length)
      errors.push(`${layer.file}: model is "none" but files are open`);
  }
  return { root, layers, errors };
}

export type CheckResult = {
  check: string;
  pass: boolean;
  /** Who can make it pass. */
  by: "agent" | "owner";
  detail: string;
};

type ShopFile = Record<string, unknown>;

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

const SAMPLE = /sample|example\.com|your town/i;

function runBuiltin(
  name: string,
  shop: ShopFile,
  root: string,
): Omit<CheckResult, "check"> {
  const text = (key: string) =>
    typeof shop[key] === "string" ? (shop[key] as string) : "";
  if (name === "config.not-sample") {
    const left = [
      "name",
      "domain",
      "host",
      "email",
      "location",
      "sells",
    ].filter((key) => !text(key).trim() || SAMPLE.test(text(key)));
    return {
      pass: left.length === 0,
      by: "agent",
      detail: left.length
        ? `still a sample value: ${left.join(", ")}`
        : "the shop's own name, address and words",
    };
  }
  if (name === "config.valid") {
    const problems: string[] = [];
    try {
      new Intl.NumberFormat(text("locale"), {
        style: "currency",
        currency: text("currency"),
      });
    } catch {
      problems.push("currency or locale is not a real one");
    }
    if (!/^[A-Za-z]{3}$/.test(text("currency")))
      problems.push("currency is not a three-letter code");
    try {
      new Intl.DateTimeFormat("en", { timeZone: text("timezone") });
    } catch {
      problems.push("timezone is not a real one");
    }
    return {
      pass: problems.length === 0,
      by: "agent",
      detail: problems.join("; ") || "currency, locale and timezone are real",
    };
  }
  if (name === "config.shipping") {
    const shipping = isObject(shop.shipping) ? shop.shipping : {};
    const problems: string[] = [];
    const whole = (value: unknown) =>
      typeof value === "number" && Number.isInteger(value) && value >= 0;
    for (const [code, rule] of Object.entries(shipping)) {
      if (!/^[A-Z]{2}$/.test(code))
        problems.push(`${code} is not a country code`);
      if (
        !isObject(rule) ||
        !whole(rule.amount) ||
        !whole(rule.extra) ||
        !whole(rule.freeAbove) ||
        typeof rule.label !== "string" ||
        !rule.label.trim()
      )
        problems.push(`${code} needs amount, extra, freeAbove and a label`);
    }
    if (!Object.keys(shipping).length) problems.push("no country is set");
    return {
      pass: problems.length === 0,
      by: "agent",
      detail:
        problems.join("; ") ||
        `${Object.keys(shipping).length} country or countries set`,
    };
  }
  if (name === "config.provider") {
    const provider = isObject(shop.fulfilment) ? shop.fulfilment.provider : "";
    const known =
      typeof provider === "string" &&
      existsSync(
        path.join(root, "src/lib/fulfilment/providers", `${provider}.ts`),
      ) &&
      !provider.startsWith("_");
    return {
      pass: known,
      by: "agent",
      detail: known
        ? `fulfilment.provider is ${provider}`
        : "fulfilment.provider names no provider in src/lib/fulfilment/providers/",
    };
  }
  // core.intact
  const changed = coreChanges(root, loadCore(root));
  return {
    pass: !changed?.length,
    by: "agent",
    detail:
      changed === null
        ? "no lock here: this is the shop the kit is built from"
        : changed.length
          ? `core files differ from the kit: ${changed.slice(0, 5).join(", ")}${changed.length > 5 ? ` and ${changed.length - 5} more` : ""}`
          : "every core file is as the kit shipped it",
  };
}

export type StatusDeps = { root?: string; env: Env };

/** Whether a check's condition holds for this shop. */
function applies(when: string | undefined, shop: ShopFile): boolean {
  if (!when) return true;
  const [kind, value] = when.split(":");
  if (kind === "provider")
    return isObject(shop.fulfilment) && shop.fulfilment.provider === value;
  return Boolean(strings(shop.packs)?.includes(value));
}

export function runCheck(
  name: string,
  shop: ShopFile,
  signoffs: Record<string, unknown>,
  deps: StatusDeps,
): CheckResult {
  const root = deps.root ?? ".";
  const kind = checkKind(name);
  if (kind === "builtin")
    return { check: name, ...runBuiltin(name, shop, root) };
  const value = name.slice(name.indexOf(":") + 1);
  if (kind === "env") {
    const names = value.split("|");
    const set = names.some((key) => Boolean(deps.env[key]?.trim()));
    return {
      check: name,
      pass: set,
      by: "owner",
      // Present or absent. The value is never looked at beyond that.
      detail: `${names.join(" or ")} is ${set ? "set" : "not set"}`,
    };
  }
  if (kind === "signoff") {
    const when = signoffs[value];
    const signed = typeof when === "string" && /^\d{4}-\d{2}-\d{2}$/.test(when);
    return {
      check: name,
      pass: signed,
      by: "owner",
      detail: signed
        ? `signed off on ${when}`
        : `waiting for the owner: npm run setup -- signoff ${value}`,
    };
  }
  if (kind === "exists") {
    const there = existsSync(path.join(root, value));
    return {
      check: name,
      pass: there,
      by: "agent",
      detail: `${value} ${there ? "exists" : "is missing"}`,
    };
  }
  if (kind === "absent") {
    const [file, needle] = [
      value.slice(0, value.indexOf("|")),
      value.slice(value.indexOf("|") + 1),
    ];
    const full = path.join(root, file);
    const found =
      existsSync(full) && readFileSync(full, "utf8").includes(needle);
    return {
      check: name,
      pass: !found,
      by: "agent",
      detail: found
        ? `${file} still holds "${needle}"`
        : `${file} holds nothing of the sample`,
    };
  }
  return { check: name, pass: false, by: "agent", detail: "unknown check" };
}

export type LayerState =
  "done" | "to do" | "waiting on you" | "blocked" | "optional";

export type LayerStatus = {
  id: string;
  order: number;
  title: string;
  who: Layer["who"];
  model: Layer["model"];
  optional: boolean;
  state: LayerState;
  /** The one to work on now: the first that is neither done nor blocked. */
  next: boolean;
  /** Layers it is waiting for. */
  blockedBy: string[];
  checks: CheckResult[];
  /** Pages to look at before signing off, while a sign-off is still waiting. */
  look: string[];
  file: string;
};

export type Status = {
  layers: LayerStatus[];
  /** Layers done, of those that are not optional. */
  done: number;
  total: number;
  /** Problems with the guides themselves. */
  errors: string[];
  /** Things the owner has allowed setup to do in their accounts. */
  allowed: string[];
  /** Core files that differ from the kit's lock. Empty when there is no lock. */
  coreChanged: string[];
};

export const SIGNOFF_FILE = "setup/signoff.json";

/**
 * Which build this shop's files first came from: the version and the commit.
 * The build writes it into both editions and leaves it out of the upgrade, so
 * after an upgrade it still names the free core the shop started as, while
 * kit.json names the build the upgrade came from.
 */
export const BASE_FILE = "setup/base.json";

/**
 * Says so when an upgrade was unpacked over a free core from another build.
 * Null when the two agree, and in a copy with no base file: the kit's own
 * repository, and a copy built before the base file existed.
 */
export function upgradeMismatch(root: string): string | null {
  const kit = readJson(path.join(root, "kit.json"));
  const base = readJson(path.join(root, BASE_FILE));
  if (!isObject(kit) || !isObject(base)) return null;
  if (typeof kit.source !== "string" || typeof base.source !== "string")
    return null;
  if (kit.source === base.source) return null;
  const name = (copy: Record<string, unknown>) =>
    `version ${String(copy.version)}, build ${String(copy.source).slice(0, 7)}`;
  return `The upgrade (${name(kit)}) was unpacked over a free core from another build (${name(base)}). The two must come from the same build. Download the free core that matches the upgrade, or the upgrade that matches this free core, and start from that.`;
}

export function setupStatus(setup: Setup, deps: StatusDeps): Status {
  const root = deps.root ?? setup.root;
  const shopRaw = readJson(path.join(root, "shop.config.json"));
  const harnessRaw = readJson(path.join(root, "harness/harness.config.json"));
  // The packs come from the harness's own file; the checks read them here.
  const shop: ShopFile = {
    ...(isObject(shopRaw) ? shopRaw : {}),
    packs: isObject(harnessRaw) ? harnessRaw.packs : [],
  };
  const signRaw = readJson(path.join(root, SIGNOFF_FILE));
  const signoffs = isObject(signRaw) ? signRaw : {};
  const states = new Map<string, LayerState>();
  const layers: LayerStatus[] = [];
  for (const layer of setup.layers) {
    const checks = layer.checks
      .filter((entry) => applies(entry.when, shop))
      .map((entry) => runCheck(entry.check, shop, signoffs, { ...deps, root }));
    const failing = checks.filter((check) => !check.pass);
    const blockedBy = layer.needs.filter((need) => states.get(need) !== "done");
    const state: LayerState = !failing.length
      ? "done"
      : blockedBy.length
        ? "blocked"
        : layer.optional
          ? "optional"
          : // An owner's layer with only the owner's steps left is theirs. A layer
            // an agent builds is still "to do": whether it has been built is
            // what the owner's sign-off records.
            layer.who === "owner" &&
              failing.every((check) => check.by === "owner")
            ? "waiting on you"
            : "to do";
    states.set(layer.id, state);
    layers.push({
      id: layer.id,
      order: layer.order,
      title: layer.title,
      who: layer.who,
      model: layer.model,
      optional: layer.optional,
      state,
      next: false,
      blockedBy: state === "blocked" ? blockedBy : [],
      checks,
      look: failing.some((check) => checkKind(check.check) === "signoff")
        ? layer.look
        : [],
      file: layer.file,
    });
  }
  const next = layers.find(
    (layer) => layer.state === "to do" || layer.state === "waiting on you",
  );
  if (next) next.next = true;
  const required = layers.filter((layer) => !layer.optional);
  return {
    layers,
    done: required.filter((layer) => layer.state === "done").length,
    total: required.length,
    errors: [
      ...setup.errors,
      ...loadThings(root).errors,
      // A copy of the kit always has a lock. The shop the kit is built from has none.
      ...(existsSync(path.join(root, "kit.json")) &&
      !existsSync(path.join(root, LOCK_FILE))
        ? [
            `${LOCK_FILE} is missing. The kit shipped with one; without it a changed core file cannot be noticed. Restore it from the kit.`,
          ]
        : []),
      ...[upgradeMismatch(root)].filter((line) => line !== null),
    ],
    allowed: allowedThings(root),
    coreChanged: coreChanges(root, loadCore(root)) ?? [],
  };
}

const MARK: Record<LayerState, string> = {
  done: "✓",
  "to do": "·",
  "waiting on you": "!",
  blocked: "×",
  optional: "○",
};

/** The status as lines for a terminal. Never a setting's value. */
export function statusLines(status: Status): string[] {
  const lines: string[] = [];
  const width = 24;
  const filled = status.total
    ? Math.round((status.done / status.total) * width)
    : 0;
  lines.push(
    `Setup: ${status.done} of ${status.total} layers done  [${"#".repeat(filled)}${"-".repeat(width - filled)}]`,
    "",
  );
  for (const layer of status.layers) {
    lines.push(
      `${MARK[layer.state]} ${String(layer.order).padStart(2)}  ${layer.title.padEnd(24)} ${layer.state}${layer.next ? "  <- next" : ""}${layer.blockedBy.length ? ` (needs ${layer.blockedBy.join(", ")})` : ""}`,
    );
    if (layer.state !== "done" && layer.state !== "blocked")
      for (const check of layer.checks)
        if (!check.pass) lines.push(`        ${check.detail}`);
  }
  lines.push(
    "",
    status.allowed.length
      ? `You have allowed setup to do for you: ${status.allowed.join(", ")}.`
      : "Nothing is set up in your accounts for you unless you allow it: npm run setup -- allow <thing>.",
    `Sign-offs and allows are your own record, in ${SIGNOFF_FILE}. Read it now and then: it should hold only what you typed.`,
  );
  const next = status.layers.find((layer) => layer.next);
  lines.push(
    "",
    next
      ? `Next: ${next.title}. Its guide is ${next.file}.`
      : status.done === status.total
        ? "Every layer is done."
        : "Nothing can move until a blocked layer's needs are met.",
  );
  return lines;
}

export type Thing = {
  layer: string;
  ask: string;
  creates: string;
  tool: string;
  commands: string[];
};

/** Words no listed command may hold: each would go live, force, delete or touch a key. */
export const NEVER_IN_A_COMMAND =
  /--prod\b|--production|\bproduction\b|--live\b|--force\b|-f\b|\bdelete\b|\brm\b|\bmerge\b|\benv\b|\bsecret|\bmain\b|\bmaster\b|[;&|`$>]|\bsudo\b|\bcurl\b/i;

/** The things the conductor may set up in the owner's accounts, once allowed. */
export function loadThings(root: string): {
  things: Record<string, Thing>;
  errors: string[];
} {
  const raw = readJson(path.join(root, "setup", "commands.json"));
  const things: Record<string, Thing> = {};
  const errors: string[] = [];
  const listed = isObject(raw) && isObject(raw.things) ? raw.things : null;
  if (!listed) return { things, errors: ["setup/commands.json has no things"] };
  for (const [name, entry] of Object.entries(listed)) {
    const commands = isObject(entry) ? strings(entry.commands) : null;
    if (
      !/^[a-z][a-z-]*$/.test(name) ||
      !isObject(entry) ||
      !commands?.length ||
      typeof entry.ask !== "string" ||
      typeof entry.creates !== "string" ||
      typeof entry.tool !== "string" ||
      typeof entry.layer !== "string"
    ) {
      errors.push(`setup/commands.json: ${name} is incomplete`);
      continue;
    }
    for (const command of commands)
      // Names in angle brackets are filled in later; the rest is fixed.
      if (NEVER_IN_A_COMMAND.test(command.replace(/<[a-z]+>/g, "NAME")))
        errors.push(
          `setup/commands.json: ${name}: "${command}" is not a command setup may run`,
        );
    things[name] = {
      layer: entry.layer,
      ask: entry.ask,
      creates: entry.creates,
      tool: entry.tool,
      commands,
    };
  }
  return { things, errors };
}

const ALLOW = "allow-";

/** Which things the owner has said yes to, by their own command. */
export function allowedThings(root: string): string[] {
  const raw = readJson(path.join(root, SIGNOFF_FILE));
  const { things } = loadThings(root);
  return Object.keys(things).filter((name) => {
    const when = isObject(raw) ? raw[`${ALLOW}${name}`] : null;
    return typeof when === "string" && /^\d{4}-\d{2}-\d{2}$/.test(when);
  });
}

/** The sign-off file with one more thing allowed today. */
export function allow(
  current: unknown,
  name: string,
  root: string,
  today: string,
): { next: Record<string, unknown> } | { error: string } {
  const { things } = loadThings(root);
  if (!Object.hasOwn(things, name))
    return {
      error: `"${name}" is not something setup can do for you. It is one of: ${Object.keys(things).join(", ")}`,
    };
  return {
    next: { ...(isObject(current) ? current : {}), [`${ALLOW}${name}`]: today },
  };
}

/** The size a layer is built at, after the owner's own setting in the config. */
export function sizeFor(layer: Layer, shop: unknown): Layer["model"] {
  const wish = isObject(shop) ? shop.setupModels : undefined;
  if (layer.model === "none") return "none";
  if (wish === "large") return "large";
  if (wish === "standard" && layer.model === "large") return "standard";
  return layer.model;
}

export type BriefDeps = StatusDeps & {
  /** The runtime's own name for each size, from its adapter file. */
  models: Record<string, string>;
  runtime: string;
};

/**
 * Everything a fresh worker is given to build one layer, and nothing more:
 * the standing rules, the guide, what is still not done, the files that are
 * open, the owner's answers so far and the model to use.
 */
export function workerBrief(
  setup: Setup,
  id: string,
  deps: BriefDeps,
): { brief: string } | { error: string } {
  const root = deps.root ?? setup.root;
  const layer = setup.layers.find((candidate) => candidate.id === id);
  if (!layer)
    return {
      error: `No layer is called "${id}". They are: ${setup.layers.map((l) => l.id).join(", ")}`,
    };
  const status = setupStatus(setup, deps).layers.find((l) => l.id === id)!;
  if (status.state === "blocked")
    return {
      error: `${layer.title} cannot be built yet: it needs ${status.blockedBy.join(", ")} first.`,
    };
  const size = sizeFor(layer, readJson(path.join(root, "shop.config.json")));
  const read = (file: string) => {
    const full = path.join(root, file);
    return existsSync(full) ? readFileSync(full, "utf8").trim() : "";
  };
  const answers = read("setup/answers.md");
  const left = status.checks.filter((check) => !check.pass);
  const parts = [
    `# Build one layer: ${layer.title}`,
    read("setup/WORKER.md"),
    `## Model\n\n${
      size === "none"
        ? "This layer has nothing to build. It is the owner's, and a conductor walks them through it."
        : `This layer asks for a ${size} model. On ${deps.runtime} that is \`${deps.models[size] ?? deps.models.standard ?? "the runtime's default"}\`.`
    }`,
    `## Files open to you\n\n${
      layer.open.length
        ? layer.open.map((file) => `- \`${file}\``).join("\n")
        : "None. This layer changes no files."
    }`,
    `## The guide\n\n${layer.body}`,
    `## Still not done\n\n${
      left.length
        ? left.map((check) => `- ${check.detail}`).join("\n")
        : "Every check passes. Report that and stop."
    }`,
    `## What the owner has said so far\n\n${answers || "Nothing recorded yet. If the guide needs an answer you do not have, say so in your report."}`,
  ];
  return { brief: `${parts.join("\n\n")}\n` };
}

/** Secrets the hidden prompt may store: named in .env.example, and a key, secret or token. */
export function keyProblem(name: string, example: string): string | null {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name)) return "that is not a setting's name";
  if (!new RegExp(`^${name}=`, "m").test(example))
    return `${name} is not a setting in .env.example`;
  if (!/(^|_)(KEY|SECRET|TOKEN)(_|$)/.test(name))
    return `${name} is a switch or an address, not a key. Set it yourself, in .env.local or at your host.`;
  return null;
}

/** Why a typed value is refused, or null. Says nothing about the value itself. */
export function valueProblem(value: string): string | null {
  if (!value.trim()) return "nothing was typed";
  if (/\s/.test(value.trim()))
    return "a key has no spaces or line breaks in it";
  // Real money starts at the host, at the last layer, by the owner's own hand.
  if (/^(sk|rk)_live_/.test(value.trim()))
    return "that is a live Stripe key. Live keys go in at your host, at the going-live layer, not here.";
  return null;
}

/** The text of an env file with one setting added or replaced. Other lines are untouched. */
export function upsertEnv(text: string, name: string, value: string): string {
  const line = `${name}=${value.trim()}`;
  const lines = text.split("\n");
  const index = lines.findIndex((entry) => entry.startsWith(`${name}=`));
  if (index >= 0) lines[index] = line;
  else {
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    lines.push(line);
  }
  return lines.join("\n").replace(/\n*$/, "\n");
}

/** The sign-off file with one more thing signed today. */
export function signOff(
  current: unknown,
  key: string,
  setup: Setup,
  today: string,
): { next: Record<string, unknown> } | { error: string } {
  const known = new Set(
    setup.layers.flatMap((layer) =>
      layer.checks
        .filter((entry) => checkKind(entry.check) === "signoff")
        .map((entry) => entry.check.slice("signoff:".length)),
    ),
  );
  if (!known.has(key))
    return {
      error: `"${key}" is not something a layer asks you to sign off. It is one of: ${[...known].sort().join(", ")}`,
    };
  return { next: { ...(isObject(current) ? current : {}), [key]: today } };
}

/** Where `setup snapshot` writes. Ignored by git, with the harness's other working files. */
export const SNAPSHOT_DIR = ".harness/snapshot";

const MIME: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/**
 * One built page as a single file that opens with no site running: its
 * styles written in, its own pictures written in, its scripts taken out.
 * It is a picture of the page to look at, not a page to use: the bag and the
 * checkout do nothing in it.
 */
export function snapshotPage(html: string, root: string): string {
  const style = (href: string) => {
    const file = path.join(
      root,
      ".next",
      href.split("?")[0].replace(/^\/_next\//, ""),
    );
    return existsSync(file)
      ? `<style>${readFileSync(file, "utf8")}</style>`
      : "";
  };
  const picture = (address: string) => {
    const clean = decodeURIComponent(address.split("?")[0]);
    const file = path.join(root, "public", clean);
    const type = MIME[path.extname(clean).toLowerCase()];
    return type && !clean.includes("..") && existsSync(file)
      ? `data:${type};base64,${readFileSync(file).toString("base64")}`
      : address;
  };
  return html
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<link\b[^>]*>/g, (tag) => {
      const href = /href="([^"]+\.css[^"]*)"/.exec(tag)?.[1];
      return /rel="stylesheet"/.test(tag) && href ? style(href) : "";
    })
    .replace(/\ssrcset="[^"]*"/gi, "")
    .replace(
      /src="\/_next\/image\?url=([^&"]+)[^"]*"/g,
      (_tag, url: string) => `src="${picture(decodeURIComponent(url))}"`,
    )
    .replace(
      /src="(\/[^"/][^"]*)"/g,
      (_tag, url: string) => `src="${picture(url)}"`,
    );
}

/** Every page of the last build, as files to look at. Returns their names. */
export function snapshotBuild(root: string): { name: string; html: string }[] {
  const built = path.join(root, ".next", "server", "app");
  if (!existsSync(path.join(built, "index.html"))) return [];
  const pages: { name: string; html: string }[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".html") && !name.startsWith("_"))
        pages.push({
          name: posix(path.relative(built, full)).replace(/\//g, "--"),
          html: snapshotPage(readFileSync(full, "utf8"), root),
        });
    }
  };
  walk(built);
  return pages;
}
