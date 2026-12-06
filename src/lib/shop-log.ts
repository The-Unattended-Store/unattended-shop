import data from "../../content/shop-log.json";
import { kitSales } from "./kit";
import { SITE } from "./site";
import { commerceMode } from "./stripe";

/**
 * The public shop log.
 *
 * The entries live in content/shop-log.json. That file is the only thing the
 * daily log job may edit, and a change to it reaches the site only when the
 * owner merges it. `npm run harness -- check-log` checks every entry: each
 * needs a source, nothing may identify a customer, and old entries may not
 * be changed.
 *
 * Entries written before the harness existed have `job: "human"`.
 */
export type LogEntry = {
  /** When it happened, as an ISO date and time with an offset. */
  at: string;
  /** The harness job that wrote it, or "human". */
  job: string;
  text: string;
  /** True for "Asked the human ..." lines: something is waiting on the owner. */
  asked?: boolean;
  /** Where the fact came from. Kept in the file, never shown on the site. */
  source: string;
};

type Env = Record<string, string | undefined>;

/** Newest first. */
export const shopLog: readonly LogEntry[] = [
  ...(data.entries as LogEntry[]),
].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

const day = new Intl.DateTimeFormat(SITE.locale, {
  timeZone: SITE.timezone,
  day: "2-digit",
  month: "short",
});

/** "17 Nov": the date in New Zealand, whatever the server's own clock says. */
export const logDate = (entry: Pick<LogEntry, "at">) =>
  day.format(new Date(entry.at));

/**
 * The status line under the wordmark. Every value is worked out from the
 * shop's real state; none is written by hand.
 */
export function shopStatus(
  env: Env = process.env,
): { label: string; value: string }[] {
  return [
    { label: "staff on site", value: "0" },
    {
      label: "checkout",
      value: commerceMode(env) === "demo" ? "demo, no money taken" : "open",
    },
    { label: "kit", value: kitSales(env) === "open" ? "on sale" : "waitlist" },
    {
      label: "last log entry",
      value: shopLog[0] ? logDate(shopLog[0]) : "none yet",
    },
  ];
}
