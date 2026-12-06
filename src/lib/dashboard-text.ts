/**
 * The shape of the members' dashboard, and how its numbers are written.
 * Shared by the server and the browser; nothing imported.
 */
import { SITE } from "./site";

export type DayTotals = {
  /** "2026-11-19", in the shop's own time zone. */
  day: string;
  pages: number;
  views: number;
  bags: number;
  orders: number;
  /** Gross, in the smallest unit of the currency (cents). */
  revenue: number;
};

export type Totals = {
  days: DayTotals[];
  designs: { name: string; href: string; views: number; bags: number }[];
  countries: { country: string; pages: number }[];
  sales: { orders: number; units: number; revenue: number };
  currency: string;
  harness: { checks: number; printed: number; shipped: number };
  members: number;
  /** The first day anything was counted, or null when nothing has been. */
  since: string | null;
};

export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];
export const asRange = (value: unknown): Range =>
  RANGES.find((range) => range === Number(value)) ?? 30;

export const SERIES = [
  { key: "pages", label: "Visits", unit: ["page opened", "pages opened"] },
  { key: "views", label: "Design views", unit: ["view", "views"] },
  { key: "bags", label: "Bag adds", unit: ["bag add", "bag adds"] },
  { key: "orders", label: "Orders", unit: ["order", "orders"] },
] as const;
export type SeriesKey = (typeof SERIES)[number]["key"];

const count = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads what /api/dashboard answered. Null when it is not a dashboard. */
export function readTotals(value: unknown): Totals | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.days) || !Array.isArray(v.designs)) return null;
  const obj = (x: unknown) => (x ?? {}) as Record<string, unknown>;
  const sales = obj(v.sales);
  const harness = obj(v.harness);
  return {
    days: v.days.map(obj).flatMap((d) =>
      typeof d.day === "string" && DAY.test(d.day)
        ? [
            {
              day: d.day,
              pages: count(d.pages),
              views: count(d.views),
              bags: count(d.bags),
              orders: count(d.orders),
              revenue: count(d.revenue),
            },
          ]
        : [],
    ),
    designs: v.designs.map(obj).flatMap((d) =>
      typeof d.name === "string" && typeof d.href === "string"
        ? [
            {
              name: d.name,
              href: d.href,
              views: count(d.views),
              bags: count(d.bags),
            },
          ]
        : [],
    ),
    countries: (Array.isArray(v.countries) ? v.countries : [])
      .map(obj)
      .flatMap((c) =>
        typeof c.country === "string" && /^[A-Z]{2}$/.test(c.country)
          ? [{ country: c.country, pages: count(c.pages) }]
          : [],
      ),
    sales: {
      orders: count(sales.orders),
      units: count(sales.units),
      revenue: count(sales.revenue),
    },
    currency:
      typeof v.currency === "string" && /^[a-z]{3}$/.test(v.currency)
        ? v.currency
        : SITE.currency.toLowerCase(),
    harness: {
      checks: count(harness.checks),
      printed: count(harness.printed),
      shipped: count(harness.shipped),
    },
    members: count(v.members),
    since: typeof v.since === "string" && DAY.test(v.since) ? v.since : null,
  };
}

/** "$1,240" for whole amounts, "$1,240.50" otherwise. */
export function money(cents: number, currency: string): string {
  try {
    return new Intl.NumberFormat(SITE.locale, {
      style: "currency",
      currency: currency.toUpperCase(),
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/**
 * "Tue 17 Nov" from "2026-11-17". The day is already in the shop's zone.
 * Written out by hand so the server and every browser print the same thing.
 */
export function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? day
    : `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}

/** How many of `rows` dots are lit for a value, so that any value above zero lights at least one. */
export const litDots = (value: number, max: number, rows: number) =>
  value <= 0 || max <= 0 ? 0 : Math.max(1, Math.round((value / max) * rows));
