import {
  ACTIVITY_KINDS,
  type ActivityKind,
  type Feed,
  type FeedEvent,
} from "./activity-text";
import { garmentNoun, getProduct, getProductBySlug } from "./catalog";
import { linesFrom } from "./handoff";
import { KIT } from "./kit";
import { getStripeConfig } from "./stripe";
import { getSupabaseConfig } from "./supabase";

/**
 * The live window: recent things that really happened in the shop, shown on
 * the home page and on /log.
 *
 * Four kinds of event, each written by plain code when the thing happens:
 * a design's page was opened, a design went into a bag, a real payment came
 * in, the hourly check ran. Nothing is made up and nothing is replayed: a
 * quiet shop shows a quiet window.
 *
 * An event never says who. The visitor's internet address is used once, by
 * the host, to work out a town and country; this code is handed only that
 * answer and stores nothing else. An order's event has no place, no
 * reference and no email.
 *
 * The events live in their own table (supabase/migrations/), apart from
 * customers and orders, which this file never reads.
 */
type Env = Record<string, string | undefined>;

/** How much of a visitor's place is shown, if the window is on at all. */
export type LiveMode = "off" | "country" | "city";

/**
 * LIVE_ACTIVITY is "city" or "country", and the database is connected.
 * Anything else, or no database: off, and the pages show the shop log alone.
 */
export function liveActivity(env: Env = process.env): LiveMode {
  const wanted = env.LIVE_ACTIVITY?.trim();
  if (wanted !== "city" && wanted !== "country") return "off";
  return getSupabaseConfig(env) ? wanted : "off";
}

/** What the menu calls the /log page: "Live" while the window is on. */
export const logPageName = (env: Env = process.env) =>
  liveActivity(env) === "off" ? "Shop log" : "Live";

export type Place = { city: string | null; country: string | null };
const NOWHERE: Place = { city: null, country: null };

/**
 * The visitor's town and country, as the host worked them out. Vercel sets
 * these headers itself and overwrites anything a client sent; anywhere else
 * they could be made up, so no place is used.
 */
export function placeFrom(
  headers: Headers,
  mode: LiveMode,
  env: Env = process.env,
): Place {
  if (mode === "off" || env.VERCEL !== "1") return NOWHERE;
  const country = headers.get("x-vercel-ip-country")?.trim() ?? "";
  if (!/^[A-Z]{2}$/.test(country)) return NOWHERE;
  if (mode !== "city") return { city: null, country };
  let city = "";
  try {
    city = decodeURIComponent(headers.get("x-vercel-ip-city") ?? "").trim();
  } catch {
    city = "";
  }
  // Letters, spaces and the marks a place name uses. Nothing else is shown.
  return /^\p{L}[\p{L}\p{M}' .-]{0,59}$/u.test(city)
    ? { city, country }
    : { city: null, country };
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

/** "Auckland, NZ", or "New Zealand" when only the country is known. */
export function placeLabel(place: Place): string | null {
  if (!place.country) return null;
  if (place.city) return `${place.city}, ${place.country}`;
  try {
    return countryNames.of(place.country) ?? place.country;
  } catch {
    return place.country;
  }
}

/** Crawlers, link previews and scripts are not visitors. */
export const looksAutomated = (userAgent: string | null) =>
  !userAgent ||
  /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|scan|curl|wget|python|node|axios|http/i.test(
    userAgent,
  );

export type ActivityEvent = {
  kind: ActivityKind;
  subject: string | null;
  quantity: number | null;
  place: Place;
};

/**
 * What a visitor's browser may report: that a design's page was opened or
 * that a design went into a bag, and only for a design in the catalogue.
 * There is no free text to pass through to a public page.
 */
export function visitorEvent(
  body: unknown,
  headers: Headers,
  mode: LiveMode,
  env: Env = process.env,
): ActivityEvent | null {
  if (mode === "off" || !body || typeof body !== "object") return null;
  const { kind, subject } = body as Record<string, unknown>;
  if (kind !== "view" && kind !== "bag") return null;
  if (typeof subject !== "string" || !getProductBySlug(subject)) return null;
  if (looksAutomated(headers.get("user-agent"))) return null;
  return {
    kind,
    subject,
    quantity: null,
    place: placeFrom(headers, mode, env),
  };
}

/**
 * A visitor's browser says a page other than a design's was opened. It is
 * counted in the day's total and never shown in the window.
 */
export const pageOpened = (body: unknown, headers: Headers) =>
  Boolean(body) &&
  typeof body === "object" &&
  (body as Record<string, unknown>).kind === "page" &&
  !looksAutomated(headers.get("user-agent"));

export type ActivityResult =
  | { state: "off" }
  | { state: "added" }
  | { state: "left-out" }
  | { state: "failed"; reason: string };

export type ActivityDeps = { env?: Env; fetchImpl?: typeof fetch };

/** One call to a database function. Never throws. Null when the window is off. */
async function call(
  name: "add_activity" | "recent_activity",
  args: Record<string, unknown>,
  deps: ActivityDeps,
): Promise<{ ok: true; body: unknown } | { ok: false; reason: string } | null> {
  const env = deps.env ?? process.env;
  const config = liveActivity(env) === "off" ? null : getSupabaseConfig(env);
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
        body: JSON.stringify(args),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(4_000),
      },
    );
    if (!response.ok)
      return { ok: false, reason: `the database answered ${response.status}` };
    return { ok: true, body: await response.json() };
  } catch {
    return { ok: false, reason: "the database could not be reached" };
  }
}

/** Adds one event. Never throws: the window is never a reason for anything else to fail. */
export async function addActivity(
  event: ActivityEvent,
  deps: ActivityDeps = {},
): Promise<ActivityResult> {
  const answer = await call(
    "add_activity",
    {
      p_kind: event.kind,
      p_subject: event.subject,
      p_quantity: event.quantity,
      p_city: event.place.city,
      p_country: event.place.country,
    },
    deps,
  );
  if (!answer) return { state: "off" };
  if (!answer.ok) return { state: "failed", reason: answer.reason };
  return { state: answer.body === true ? "added" : "left-out" };
}

/** A log line for a write: what happened, never what was written. */
export const activityLog = (what: string, result: ActivityResult) =>
  `[activity] ${JSON.stringify({ what, ...result })}`;

/** The hourly check ran. Says that it ran, never what it found. */
export const noteCheck = (deps: ActivityDeps = {}) =>
  addActivity(
    { kind: "check", subject: null, quantity: null, place: NOWHERE },
    deps,
  );

/**
 * A real payment came in. A test-mode payment is not an order and is never
 * shown as one. The event holds what was bought and how many, and nothing
 * about the buyer.
 */
export async function noteOrder(
  session: Record<string, unknown>,
  deps: ActivityDeps = {},
): Promise<ActivityResult> {
  const env = deps.env ?? process.env;
  if (liveActivity(env) === "off") return { state: "off" };
  if (session.livemode !== true || session.payment_status !== "paid")
    return { state: "left-out" };
  try {
    const metadata = (session.metadata ?? {}) as Record<string, unknown>;
    if (metadata.kind === "digital")
      return await addActivity(
        { kind: "order", subject: "kit", quantity: 1, place: NOWHERE },
        deps,
      );
    const lines = await linesFrom(
      String(session.id),
      getStripeConfig(env),
      deps.fetchImpl ?? fetch,
    );
    const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
    if (quantity < 1) return { state: "left-out" };
    const designs = new Set(lines.map((line) => line.productId));
    const only = designs.size === 1 ? getProduct([...designs][0]) : undefined;
    return await addActivity(
      {
        kind: "order",
        subject: only?.slug ?? null,
        quantity: Math.min(quantity, 999),
        place: NOWHERE,
      },
      deps,
    );
  } catch {
    return { state: "failed", reason: "the order could not be read" };
  }
}

function productFor(subject: unknown): FeedEvent["product"] {
  if (subject === "kit") return { name: KIT.name, href: "/kit" };
  const product = typeof subject === "string" && getProductBySlug(subject);
  return product
    ? {
        name: `${product.name} ${garmentNoun(product)}`,
        href: `/products/${product.slug}`,
      }
    : null;
}

/**
 * The newest events, ready to show. Null when the window is off or the
 * database did not answer; the page then shows the shop log alone. A row
 * about a design that is no longer in the catalogue is left out.
 */
export async function recentActivity(
  limit = 30,
  deps: ActivityDeps = {},
): Promise<Feed | null> {
  const answer = await call("recent_activity", { p_limit: limit }, deps);
  if (!answer?.ok || !answer.body || typeof answer.body !== "object")
    return null;
  const { events, views_last_hour: views } = answer.body as Record<
    string,
    unknown
  >;
  if (!Array.isArray(events)) return null;
  const shown: FeedEvent[] = [];
  for (const entry of events) {
    const row = (entry ?? {}) as Record<string, unknown>;
    const kind = ACTIVITY_KINDS.find((known) => known === row.kind);
    if (!kind || typeof row.at !== "string" || Number.isNaN(Date.parse(row.at)))
      continue;
    const product = productFor(row.subject);
    if ((kind === "view" || kind === "bag") && !product) continue;
    shown.push({
      at: new Date(row.at).toISOString(),
      kind,
      place:
        kind === "view" || kind === "bag"
          ? placeLabel({
              city: typeof row.city === "string" ? row.city : null,
              country: typeof row.country === "string" ? row.country : null,
            })
          : null,
      product,
      quantity:
        typeof row.quantity === "number" && Number.isInteger(row.quantity)
          ? row.quantity
          : null,
    });
  }
  return {
    events: shown,
    viewsLastHour:
      typeof views === "number" && views > 0 ? Math.floor(views) : 0,
  };
}
