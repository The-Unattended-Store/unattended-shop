import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { resolveMx } from "node:dns/promises";
import { liveActivity } from "./activity";
import { garmentNoun, getProductBySlug } from "./catalog";
import { readTotals, type Totals } from "./dashboard-text";
import { addContact, getResendConfig } from "./resend";
import { SITE } from "./site";
import { getSupabaseConfig } from "./supabase";

/**
 * The members' dashboard: the live window's bigger sibling. Daily totals of
 * what happened in the shop, shown to anyone who signs up with an email.
 *
 * It shows numbers for days, never people. Sales are real payments only,
 * gross: no margin, no refunds, no customer. The totals live in their own
 * tables (supabase/migrations/); the orders table is only ever added up.
 *
 * A member is an email address. Signing up puts the address on the kit
 * waiting list and sets one cookie that says "this browser is a member" and
 * nothing else: it does not hold the address.
 */
type Env = Record<string, string | undefined>;
export type DashboardDeps = { env?: Env; fetchImpl?: typeof fetch };

/**
 * On whenever the live window is on (so the database is connected), unless
 * MEMBER_DASHBOARD=off.
 */
export const dashboardOn = (env: Env = process.env) =>
  liveActivity(env) !== "off" && env.MEMBER_DASHBOARD?.trim() !== "off";

/** The time zone a "day" is counted in. */
const zone = (env: Env) => env.SHOP_TIMEZONE?.trim() || SITE.timezone;

async function call(
  name: "count_total" | "join_member" | "dashboard_totals",
  args: Record<string, unknown>,
  deps: DashboardDeps,
): Promise<{ ok: true; body: unknown } | { ok: false; reason: string } | null> {
  const env = deps.env ?? process.env;
  const config = dashboardOn(env) ? getSupabaseConfig(env) : null;
  if (!config) return null;
  try {
    const response = await (deps.fetchImpl ?? fetch)(
      `${config.url}/rest/v1/rpc/${name}`,
      {
        method: "POST",
        headers: {
          apikey: config.key,
          Authorization: `Bearer ${config.key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...args, p_zone: zone(env) }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      },
    );
    if (!response.ok)
      return { ok: false, reason: `the database answered ${response.status}` };
    return { ok: true, body: await response.json() };
  } catch {
    return { ok: false, reason: "the database could not be reached" };
  }
}

export type CountMetric = "page" | "view" | "bag" | "check";

/** Adds one to today's total. Never throws; a failure only means a count was missed. */
export async function countTotal(
  metric: CountMetric,
  subject: string | null,
  country: string | null,
  deps: DashboardDeps = {},
): Promise<"off" | "counted" | "left-out" | "failed"> {
  const answer = await call(
    "count_total",
    { p_metric: metric, p_subject: subject ?? "", p_country: country ?? "" },
    deps,
  );
  if (!answer) return "off";
  if (!answer.ok) return "failed";
  return answer.body === true ? "counted" : "left-out";
}

/**
 * The dashboard's numbers for the last `days` days. Null when it is off or
 * the database did not answer. A design that has left the catalogue is left
 * out, so nothing is shown that cannot be opened.
 */
export async function dashboardTotals(
  days: number,
  deps: DashboardDeps = {},
): Promise<Totals | null> {
  const answer = await call("dashboard_totals", { p_days: days }, deps);
  if (!answer?.ok || !answer.body || typeof answer.body !== "object")
    return null;
  const body = answer.body as Record<string, unknown>;
  const designs = (Array.isArray(body.designs) ? body.designs : []).flatMap(
    (entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      const product =
        typeof row.subject === "string" && getProductBySlug(row.subject);
      return product
        ? [
            {
              name: `${product.name} ${garmentNoun(product)}`,
              href: `/products/${product.slug}`,
              views: row.views,
              bags: row.bags,
            },
          ]
        : [];
    },
  );
  return readTotals({ ...body, designs });
}

/* ---------- membership ---------- */

export const MEMBER_COOKIE = "member";
const MEMBER_DAYS = 180;

/**
 * The key the cookie is signed with: MEMBER_SECRET when set, otherwise one
 * worked out from the database key, so there is nothing extra to set up.
 * Null when neither exists.
 */
function signingKey(env: Env, purpose = "member-cookie-v1"): Buffer | null {
  const own = env.MEMBER_SECRET?.trim();
  const base = own && own.length >= 32 ? own : getSupabaseConfig(env)?.key;
  return base ? createHmac("sha256", base).update(purpose).digest() : null;
}

const sign = (expires: number, key: Buffer) =>
  createHmac("sha256", key).update(String(expires)).digest("hex");

/** A cookie value good for six months: when it runs out, and proof this shop wrote it. */
export function memberToken(
  env: Env = process.env,
  now: number = Date.now(),
): string | null {
  const key = signingKey(env);
  if (!key) return null;
  const expires = Math.floor(now / 1000) + MEMBER_DAYS * 86_400;
  return `${expires}.${sign(expires, key)}`;
}

export function isMember(
  token: string | null | undefined,
  env: Env = process.env,
  now: number = Date.now(),
): boolean {
  const key = signingKey(env);
  const match = /^(\d{10})\.([0-9a-f]{64})$/.exec(token ?? "");
  if (!key || !match || !dashboardOn(env)) return false;
  const expires = Number(match[1]);
  if (expires * 1000 <= now) return false;
  const given = Buffer.from(match[2], "hex");
  const wanted = Buffer.from(sign(expires, key), "hex");
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

export const memberCookie = (token: string) =>
  `${MEMBER_COOKIE}=${token}; Path=/; Max-Age=${MEMBER_DAYS * 86_400}; HttpOnly; Secure; SameSite=Lax`;

/** The member cookie's value from a request's Cookie header. */
export const memberTokenFrom = (cookieHeader: string | null) =>
  /(?:^|;\s*)member=([^;]+)/.exec(cookieHeader ?? "")?.[1] ?? null;

/* ---------- the emailed link ---------- */

const LINK_MINUTES = 30;

/** Seals a small record so only this shop can read or make one. */
function seal(record: Record<string, unknown>, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const sealed = Buffer.concat([
    cipher.update(JSON.stringify(record), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64url");
}

/** What a sealed record says. Null when it is not ours or was altered. */
function unseal(
  token: string | null | undefined,
  key: Buffer | null,
): Record<string, unknown> | null {
  if (!key || !token || !/^[A-Za-z0-9_-]{40,700}$/.test(token)) return null;
  try {
    const raw = Buffer.from(token, "base64url");
    const open = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12));
    open.setAuthTag(raw.subarray(12, 28));
    const said: unknown = JSON.parse(
      Buffer.concat([open.update(raw.subarray(28)), open.final()]).toString(
        "utf8",
      ),
    );
    return said && typeof said === "object" && !Array.isArray(said)
      ? (said as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * What goes in the emailed link: the address and when the link runs out,
 * sealed so that only this shop can read or make one. The address is not
 * readable in the link, and nothing is stored until the link is used.
 */
export function linkToken(
  email: string,
  env: Env = process.env,
  now: number = Date.now(),
): string | null {
  const key = signingKey(env, "member-link-v1");
  return key ? seal({ e: email, x: now + LINK_MINUTES * 60_000 }, key) : null;
}

/** The address a link was made for. Null when it is not ours, altered or out of time. */
export function readLinkToken(
  token: string | null | undefined,
  env: Env = process.env,
  now: number = Date.now(),
): string | null {
  const said = unseal(token, signingKey(env, "member-link-v1"));
  return said &&
    typeof said.e === "string" &&
    typeof said.x === "number" &&
    said.x > now
    ? said.e
    : null;
}

/* ---------- the emailed code ---------- */

/**
 * One email, and so one code, per address for this long: a second press
 * inside it asks the email service for the same email again, and must be
 * handed the code that email already carries.
 */
export const CODE_WINDOW_MS = 120_000;

/**
 * The six digits emailed beside the link, for someone who reads their email
 * on one device and wants the dashboard on another. Worked out from the
 * address, the time and this shop's key, so nothing is stored.
 */
export function memberCode(
  email: string,
  env: Env = process.env,
  now: number = Date.now(),
): string | null {
  const key = signingKey(env, "member-code-v1");
  if (!key) return null;
  const number = createHmac("sha256", key)
    .update(`${email}|${Math.floor(now / CODE_WINDOW_MS)}`)
    .digest()
    .readUInt32BE(0);
  return String(number % 1_000_000).padStart(6, "0");
}

/**
 * What the sign-up page holds while it waits for the code: the address, the
 * code and when it runs out, sealed like the link. The page cannot read it;
 * it hands it back with what the visitor typed.
 */
export function codeTicket(
  email: string,
  env: Env = process.env,
  now: number = Date.now(),
): string | null {
  const key = signingKey(env, "member-ticket-v1");
  const code = memberCode(email, env, now);
  return key && code
    ? seal({ e: email, c: code, x: now + LINK_MINUTES * 60_000 }, key)
    : null;
}

/** The address a ticket is for and the code that opens it. Null when it is not ours, altered or out of time. */
export function readCodeTicket(
  ticket: string | null | undefined,
  env: Env = process.env,
  now: number = Date.now(),
): { email: string; code: string } | null {
  const said = unseal(ticket, signingKey(env, "member-ticket-v1"));
  return said &&
    typeof said.e === "string" &&
    typeof said.c === "string" &&
    typeof said.x === "number" &&
    said.x > now
    ? { email: said.e, code: said.c }
    : null;
}

/** Whether two codes are the same, without the time taken saying where they differ. */
export function sameCode(given: string, wanted: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(wanted);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Names one address for limits and repeat-send keys without keeping it. */
export const addressMark = (email: string) =>
  createHash("sha256").update(email).digest("hex").slice(0, 32);

export type MailCheck = (domain: string) => Promise<boolean>;

/**
 * Does this domain take mail at all? A cheap check that stops made-up
 * addresses like a@b.cd. When the question cannot be answered in two
 * seconds, the address is given the benefit of the doubt.
 */
export const takesMail: MailCheck = async (domain) => {
  try {
    const records = await Promise.race([
      resolveMx(domain),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2_000)),
    ]);
    return records === null || records.some((record) => record.exchange);
  } catch (error) {
    const code = (error as { code?: string }).code;
    return code !== "ENOTFOUND" && code !== "ENODATA";
  }
};

/** The check joinMember uses. Tests swap it so they never touch the network. */
export const mail: { check: MailCheck } = { check: takesMail };

export type JoinResult =
  | { state: "off" }
  | { state: "joined"; fresh: boolean }
  | { state: "refused"; reason: string }
  | { state: "failed"; reason: string };

/**
 * Makes an address a member, and puts it on the kit waiting list when that
 * list is connected. The list is a courtesy copy: if the email provider
 * refuses, the person is still a member and the log says the copy failed.
 */
export async function joinMember(
  email: string,
  deps: DashboardDeps & { mailCheck?: MailCheck } = {},
): Promise<JoinResult> {
  const env = deps.env ?? process.env;
  if (!dashboardOn(env)) return { state: "off" };
  const domain = email.slice(email.lastIndexOf("@") + 1);
  if (!(await (deps.mailCheck ?? mail.check)(domain)))
    return {
      state: "refused",
      reason: "That address does not look like it can receive email.",
    };
  const answer = await call("join_member", { p_email: email }, deps);
  if (!answer) return { state: "off" };
  if (!answer.ok) return { state: "failed", reason: answer.reason };
  if (answer.body === "busy")
    return {
      state: "refused",
      reason: "A lot of sign-ups just now. Try again in an hour.",
    };
  const fresh = answer.body === "new";
  if (fresh) {
    try {
      const list = getResendConfig(env, "kit");
      if (list) await addContact(email, list, deps.fetchImpl ?? fetch);
    } catch (error) {
      // Never the address: only that the copy to the list did not happen.
      console.error(
        `[member] ${JSON.stringify({ kitList: "failed", why: error instanceof Error ? error.message : "unknown" })}`,
      );
    }
  }
  return { state: "joined", fresh };
}
