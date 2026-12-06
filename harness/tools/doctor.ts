import { existsSync } from "node:fs";
import path from "node:path";
import { licenceReady, mintLicence, readLicence } from "../../src/lib/licence";
import { emailSwitch, getSendConfig } from "../../src/lib/email";
import { setting, type Renamed } from "../../src/lib/setting";
import {
  signWebhookPayload,
  verifyWebhookSignature,
} from "../../src/lib/stripe";
import { RUNTIMES, type Harness } from "../lib/job";
import {
  HOST_FACTS,
  isRepositoryHost,
  proposals,
  harnessStripeKey,
  resendSegmentSize,
  stripeList,
} from "../lib/sources";

/**
 * Doctor: tests each connection the harness needs and says pass or fail.
 *
 * Every test is a harmless read. Nothing is created, sent or changed, and no
 * key is ever printed: a row says whether a key works, never what it is.
 * "not set" is not a failure; it is the list of what is still to connect.
 */
type Env = Record<string, string | undefined>;

/**
 * What an adapter's settings hold until the owner names the shop's mail
 * connector. Doctor is in the free core and the adapters are not, so this is
 * its own copy; tests/paid-kit.test.ts holds it to theirs.
 */
export const MAIL_PLACEHOLDER = "REPLACE-WITH-YOUR-MAIL-CONNECTOR";

export type DoctorRow = {
  name: string;
  status: "pass" | "fail" | "warn" | "not set";
  detail: string;
};

export type DoctorDeps = {
  env: Env;
  harness: Harness;
  /**
   * The mail connector as the configured runtime's adapter names it. Left out
   * when this copy of the kit holds no adapter: then no job reads mail.
   */
  adapter?: { mail: { server: string } };
  fetchImpl?: typeof fetch;
  /** Extra checks from packs, e.g. the printer. */
  extra?: ((env: Env, fetchImpl: typeof fetch) => Promise<DoctorRow[]>)[];
};

const has = (env: Env, name: string) => Boolean(env[name]?.trim());
/** A renamed setting, under either of its names. */
const hasSetting = (env: Env, name: Renamed) =>
  Boolean(setting(env, name)?.trim());

export async function runDoctor(deps: DoctorDeps): Promise<DoctorRow[]> {
  const { env, harness, adapter } = deps;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const rows: DoctorRow[] = [];
  const add = (name: string, status: DoctorRow["status"], detail: string) => {
    rows.push({ name, status, detail });
  };

  // --- the runtime ---
  const known = (RUNTIMES as readonly string[]).includes(
    harness.config.runtime,
  );
  add(
    "Agent runtime",
    !known ? "fail" : adapter ? "pass" : "not set",
    !known
      ? `"${harness.config.runtime}" is not one of ${RUNTIMES.join(", ")}`
      : adapter
        ? `${harness.config.runtime}. Export with "npm run harness -- export".`
        : `${harness.config.runtime} is named in harness/harness.config.json, but this copy of the kit holds no adapter to export the jobs with.`,
  );

  // --- the harness itself ---
  add(
    "Job files",
    harness.errors.length ? "fail" : "pass",
    harness.errors.length
      ? `${harness.errors.length} problem(s): run "npm run harness -- validate"`
      : `${harness.jobs.length} valid`,
  );

  // --- payments, read-only, for the scripts ---
  const stripe = harnessStripeKey(env);
  if (!has(env, "HARNESS_STRIPE_KEY"))
    add(
      "Stripe, read-only key for the harness",
      "not set",
      "HARNESS_STRIPE_KEY. Numbers, order look-up and the webhook check need it.",
    );
  else if (!stripe)
    add(
      "Stripe, read-only key for the harness",
      "fail",
      "HARNESS_STRIPE_KEY is not a Stripe key",
    );
  else {
    const sessions = await stripeList(
      "/v1/checkout/sessions",
      "",
      env,
      fetchImpl,
    );
    if (!sessions.available)
      add("Stripe, read-only key for the harness", "fail", sessions.reason);
    else if (!stripe.restricted)
      add(
        "Stripe, read-only key for the harness",
        "warn",
        "works, but it is a full secret key. Replace it with a restricted key (rk_...) that can only read.",
      );
    else
      add(
        "Stripe, read-only key for the harness",
        "pass",
        "can read checkout sessions",
      );
  }

  // --- payments, the shop's own keys (normally set at the host, not here) ---
  if (has(env, "STRIPE_WEBHOOK_SECRET")) {
    const secret = env.STRIPE_WEBHOOK_SECRET!.trim();
    try {
      // A local self-test: sign a made-up event and check the signature. Nothing is sent anywhere.
      verifyWebhookSignature(
        "{}",
        signWebhookPayload("{}", secret, Math.floor(Date.now() / 1000)),
        secret,
      );
      add(
        "Stripe webhook secret",
        secret.startsWith("whsec_") ? "pass" : "warn",
        secret.startsWith("whsec_")
          ? "present and usable"
          : "present, but does not look like a Stripe signing secret (whsec_...)",
      );
    } catch {
      add(
        "Stripe webhook secret",
        "fail",
        "could not sign and verify a test event",
      );
    }
  } else
    add(
      "Stripe webhook secret",
      "not set",
      "STRIPE_WEBHOOK_SECRET (set at the host for the live site)",
    );

  // --- the kit ---
  if (!hasSetting(env, "DIGITAL_LICENCE_SECRET"))
    add(
      "Licence signing secret",
      "not set",
      "DIGITAL_LICENCE_SECRET: any random text of 32 characters or more",
    );
  else if (!licenceReady(env))
    add("Licence signing secret", "fail", "shorter than 32 characters");
  else {
    const key = mintLicence(
      { session: "cs_test_doctorselftest", sku: "doctor", demo: false },
      env,
    );
    add(
      "Licence signing secret",
      readLicence(key, env) ? "pass" : "fail",
      "made and checked a test link locally",
    );
  }
  add(
    "Kit file storage",
    hasSetting(env, "DIGITAL_FILE_URL")
      ? /^https:\/\//.test(setting(env, "DIGITAL_FILE_URL")!.trim())
        ? "pass"
        : "fail"
      : "not set",
    hasSetting(env, "DIGITAL_FILE_URL")
      ? "address is set (not fetched: that would download the file)"
      : "DIGITAL_FILE_URL. Needed only once the real file exists.",
  );

  // --- lists ---
  for (const [label, name] of [
    ["Shop list (Resend)", "RESEND_SEGMENT_ID"],
    ["Kit waitlist (Resend)", "RESEND_KIT_SEGMENT_ID"],
  ] as const) {
    if (!has(env, "RESEND_API_KEY") || !has(env, name)) {
      add(label, "not set", `RESEND_API_KEY and ${name}`);
      continue;
    }
    const size = await resendSegmentSize(env[name], env, fetchImpl);
    add(
      label,
      size.available ? "pass" : "fail",
      size.available ? `reachable, ${size.value} contact(s)` : size.reason,
    );
  }

  // --- customer emails: report the switches, never send a test ---
  for (const [label, kind, flag] of [
    ["Kit delivery email", "kit-delivery", "DIGITAL_DELIVERY_EMAIL"],
    ["Shipping email", "shipping", "SHIPPING_EMAIL"],
  ] as const) {
    if (emailSwitch(kind, env) !== "true")
      add(label, "not set", `switched off (${flag}). Nothing is sent.`);
    else
      add(
        label,
        getSendConfig(kind, env) ? "warn" : "fail",
        getSendConfig(kind, env)
          ? "SWITCHED ON: customers will be emailed. No test email was sent."
          : "switched on, but RESEND_API_KEY or EMAIL_FROM is missing or wrong",
      );
  }

  // --- the repository ---
  const host = harness.config.repository.host;
  if (!isRepositoryHost(host))
    add(
      "Repository token",
      "fail",
      `repository.host in harness/harness.config.json is "${host}", which is not ${Object.keys(HOST_FACTS).join(" or ")}`,
    );
  else if (!HOST_FACTS[host].settings.every((name) => has(env, name)))
    add(
      "Repository token",
      "not set",
      `${HOST_FACTS[host].settings.join(" and ")}. The log and weekly numbers read ${HOST_FACTS[host].request}s with it.`,
    );
  else {
    const open = await proposals(host, "opened", null, env, fetchImpl);
    add(
      "Repository token",
      open.available ? "pass" : "fail",
      open.available
        ? `can read ${HOST_FACTS[host].request}s (${open.value.length} open)`
        : open.reason,
    );
    if (open.available)
      add(
        "Main branch is protected",
        "warn",
        `not checked by this tool. Confirm in your code host that this token cannot push to "${harness.config.repository.main_branch}".`,
      );
  }

  // --- the mailbox and the journal ---
  if (adapter)
    add(
      "Mail connector",
      adapter.mail.server === MAIL_PLACEHOLDER ? "not set" : "warn",
      adapter.mail.server === MAIL_PLACEHOLDER
        ? `name it in harness/adapters/${harness.config.runtime}/adapter.yaml. Support triage is not exported until you do.`
        : `named "${adapter.mail.server}". Not tested from here: it is connected inside the agent runtime. Confirm it is the shop's own mailbox and that it cannot send.`,
    );
  const journal = harness.config.journal.dir;
  add(
    "Journal",
    existsSync(path.join(journal, ".git")) ? "pass" : "not set",
    existsSync(path.join(journal, ".git"))
      ? `${journal} is a checkout`
      : `${journal} is not set up. See harness/runbooks/journal.md.`,
  );

  for (const check of deps.extra ?? [])
    rows.push(...(await check(env, fetchImpl)));
  return rows;
}

const MARK: Record<DoctorRow["status"], string> = {
  pass: "✓ pass   ",
  fail: "✗ FAIL   ",
  warn: "! check  ",
  "not set": "· not set",
};

export function doctorLines(rows: readonly DoctorRow[]): string[] {
  const width = Math.max(...rows.map((row) => row.name.length));
  const failed = rows.filter((row) => row.status === "fail").length;
  const unset = rows.filter((row) => row.status === "not set").length;
  return [
    ...rows.map(
      (row) => `${MARK[row.status]}  ${row.name.padEnd(width)}  ${row.detail}`,
    ),
    "",
    failed
      ? `${failed} connection(s) failed.`
      : `No failures. ${unset} thing(s) not connected yet.`,
  ];
}
