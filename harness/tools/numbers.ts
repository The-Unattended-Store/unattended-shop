import { externalIdFor } from "../../src/lib/handoff";
import { SITE } from "../../src/lib/site";
import type { Period } from "../lib/time";
import { unix } from "../lib/time";
import {
  HOST_FACTS,
  isRepositoryHost,
  proposals,
  printerOrders,
  resendSegmentSize,
  stripeList,
  unavailable,
  type PrinterOrder,
  type Source,
} from "../lib/sources";
import { readJournal, sumCounts } from "./journal";

/**
 * The numbers. Every figure in a report or in the public log comes from here:
 * a plain script that asks the source system. Agents write the sentences
 * around these figures and may not change one.
 *
 * When a source cannot be reached its row says so. Nothing is estimated.
 */
type Env = Record<string, string | undefined>;

export type OrderNumbers = {
  /** Paid kit purchases. */
  kits: number;
  /** Paid tee orders, and the number of tees in them. */
  teeOrders: number;
  tees: number;
  /** Total paid, in NZ cents. Private: never used in the public log. */
  revenue: number;
  /** The part of that paid for tee orders, shipping included. */
  teeRevenue: number;
  refunds: number;
  refunded: number;
  disputes: number;
  /** Stripe session id and paid time of each tee order, to pair with the printer's records. */
  teeSessions: { id: string; created: number }[];
};

export type PrinterNumbers = {
  /** Orders the printer received in the period. */
  received: number;
  /** Of those: still drafts waiting for the owner, shipped, and failed or on hold. */
  waiting: number;
  shipped: number;
  failed: number;
  /** What the printer charges for them, in cents, and in which currency. */
  cost: number;
  currency: string | null;
  /** Median seconds from payment to the printer having the order. Null when nothing can be paired. */
  medianHandoffSeconds: number | null;
};

export type Numbers = {
  period: { label: string; from: string; to: string };
  /** The code host the proposals were read from. */
  repositoryHost?: string;
  orders: Source<OrderNumbers>;
  printer: Source<PrinterNumbers>;
  waitlist: { shop: Source<number>; kit: Source<number> };
  mergeRequests: Source<{
    merged: number;
    open: number;
    waitingOnOwner: number;
  }>;
  /** Counts recorded by each job in the journal. */
  jobs: Record<string, Record<string, number>>;
};

export type NumbersDeps = {
  env: Env;
  fetchImpl?: typeof fetch;
  /** Folder holding the journal; omitted when there is none yet. */
  journalDir?: string;
  /** The code host proposals are read from. GitLab when not given. */
  repositoryHost?: string;
};

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

/** "1x sample-two-tee M; 2x sample-four-tee L" means three tees. */
export const teesInPackList = (packList: unknown): number =>
  typeof packList === "string"
    ? packList
        .split(";")
        .map((part) => /^\s*(\d+)x\s/.exec(part))
        .reduce((sum, match) => sum + (match ? Number(match[1]) : 0), 0)
    : 0;

async function orderNumbers(
  period: Period,
  env: Env,
  fetchImpl: typeof fetch,
): Promise<Source<OrderNumbers>> {
  const range = `created%5Bgte%5D=${unix(period.from)}&created%5Blt%5D=${unix(period.to)}`;
  const sessions = await stripeList(
    "/v1/checkout/sessions",
    `status=complete&${range}`,
    env,
    fetchImpl,
  );
  if (!sessions.available) return sessions;
  const refunds = await stripeList("/v1/refunds", range, env, fetchImpl);
  if (!refunds.available) return refunds;
  const disputes = await stripeList("/v1/disputes", range, env, fetchImpl);
  if (!disputes.available) return disputes;
  const numbers: OrderNumbers = {
    kits: 0,
    teeOrders: 0,
    tees: 0,
    revenue: 0,
    teeRevenue: 0,
    refunds: refunds.value.length,
    refunded: refunds.value.reduce(
      (sum, refund) => sum + (Number(refund.amount) || 0),
      0,
    ),
    disputes: disputes.value.length,
    teeSessions: [],
  };
  for (const session of sessions.value) {
    if (session.payment_status !== "paid") continue;
    const metadata = record(session.metadata);
    const paid = Number(session.amount_total) || 0;
    numbers.revenue += paid;
    if (metadata.kind === "digital") numbers.kits += 1;
    else {
      numbers.teeOrders += 1;
      numbers.teeRevenue += paid;
      numbers.tees += teesInPackList(metadata.pack_list);
      numbers.teeSessions.push({
        id: String(session.id),
        created: Number(session.created) || 0,
      });
    }
  }
  return { available: true, value: numbers };
}

const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
};

/** What the printer has, for the orders it received in the period. */
export function printerNumbers(
  all: readonly PrinterOrder[],
  period: Period,
  teeSessions: readonly { id: string; created: number }[],
): PrinterNumbers {
  const orders = all.filter(
    (order) =>
      order.created >= unix(period.from) &&
      order.created < unix(period.to) &&
      order.status !== "canceled",
  );
  const byReference = new Map(all.map((order) => [order.externalId, order]));
  const waits = teeSessions
    .map((session) => {
      const order = byReference.get(externalIdFor(session.id));
      return order ? order.created - session.created : null;
    })
    .filter((seconds): seconds is number => seconds !== null && seconds >= 0);
  const currencies = [
    ...new Set(orders.map((order) => order.currency).filter(Boolean)),
  ];
  return {
    received: orders.length,
    waiting: orders.filter((order) => order.status === "draft").length,
    shipped: orders.filter((order) =>
      ["fulfilled", "partial"].includes(order.status),
    ).length,
    failed: orders.filter((order) =>
      ["failed", "onhold"].includes(order.status),
    ).length,
    cost: orders.reduce((sum, order) => sum + (order.costTotal ?? 0), 0),
    // A mix of currencies cannot be added up honestly, so it is reported as unknown.
    currency: currencies.length === 1 ? currencies[0] : null,
    medianHandoffSeconds: median(waits),
  };
}

export async function collectNumbers(
  period: Period,
  deps: NumbersDeps,
): Promise<Numbers> {
  const { env } = deps;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const host = deps.repositoryHost ?? "gitlab";
  const [orders, printed, shop, kit, merged, open] = await Promise.all([
    orderNumbers(period, env, fetchImpl),
    printerOrders(env, fetchImpl),
    resendSegmentSize(env.RESEND_SEGMENT_ID, env, fetchImpl),
    resendSegmentSize(
      env.RESEND_DIGITAL_SEGMENT_ID?.trim()
        ? env.RESEND_DIGITAL_SEGMENT_ID
        : env.RESEND_KIT_SEGMENT_ID,
      env,
      fetchImpl,
    ),
    proposals(host, "merged", period.from, env, fetchImpl),
    proposals(host, "opened", null, env, fetchImpl),
  ]);
  const mergeRequests: Numbers["mergeRequests"] =
    merged.available && open.available
      ? {
          available: true,
          value: {
            merged: merged.value.length,
            open: open.value.length,
            waitingOnOwner: open.value.filter((mr) =>
              mr.labels.some((label) => label.startsWith("needs-owner")),
            ).length,
          },
        }
      : unavailable(
          !merged.available
            ? merged.reason
            : !open.available
              ? open.reason
              : "",
        );
  return {
    repositoryHost: host,
    period: {
      label: period.label,
      from: period.from.toISOString(),
      to: period.to.toISOString(),
    },
    orders,
    printer: printed.available
      ? {
          available: true,
          value: printerNumbers(
            printed.value,
            period,
            orders.available ? orders.value.teeSessions : [],
          ),
        }
      : printed,
    waitlist: { shop, kit },
    mergeRequests,
    jobs: deps.journalDir
      ? sumCounts(readJournal(deps.journalDir, period.from, period.to))
      : {},
  };
}

/** "NZ$1,234.00": the amount with its currency spelt out, so a report never leaves it to be guessed. */
const money = (cents: number, currency: string) => {
  const code = currency.toUpperCase();
  const plain = `${code} ${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  try {
    const written = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
    // "NZ$41.19" names its currency. A bare "$41.19" or "€41.19" does not,
    // so those are written with the code: "USD 41.19".
    return /[A-Za-z]/.test(written) ? written : plain;
  } catch {
    return plain;
  }
};

const duration = (seconds: number) =>
  seconds < 120
    ? `${seconds} seconds`
    : seconds < 7200
      ? `${Math.round(seconds / 60)} minutes`
      : `${Math.round(seconds / 3600)} hours`;

const facts = (numbers: Numbers) =>
  HOST_FACTS[
    isRepositoryHost(numbers.repositoryHost) ? numbers.repositoryHost : "gitlab"
  ];
const hostName = (numbers: Numbers) => facts(numbers).name;
const requestWord = (numbers: Numbers) => facts(numbers).request;
const requestsLabel = (numbers: Numbers) =>
  `${requestWord(numbers)[0].toUpperCase()}${requestWord(numbers).slice(1)}s`;

/** The table that goes into the weekly report, exactly as produced. */
export function numbersTable(
  numbers: Numbers,
  currency: string = SITE.currency,
): string {
  const shopCurrency = currency.toUpperCase();
  const rows: [string, string][] = [];
  const na = (reason: string) => `not available (${reason})`;
  if (numbers.orders.available) {
    const o = numbers.orders.value;
    rows.push(
      ["Kits sold", String(o.kits)],
      ["Tee orders", String(o.teeOrders)],
      ["Tees in those orders", String(o.tees)],
      ["Paid, all orders", money(o.revenue, shopCurrency)],
      [
        "Paid, tee orders (shipping included)",
        money(o.teeRevenue, shopCurrency),
      ],
      ["Refunds", `${o.refunds} (${money(o.refunded, shopCurrency)})`],
      ["Disputes", String(o.disputes)],
    );
  } else rows.push(["Orders and payments", na(numbers.orders.reason)]);
  if (numbers.printer.available) {
    const p = numbers.printer.value;
    rows.push(
      ["Orders the printer received", String(p.received)],
      ["Waiting for you to confirm", String(p.waiting)],
      ["Shipped", String(p.shipped)],
      ["Failed or on hold at the printer", String(p.failed)],
      [
        "Printer's charge for those orders",
        p.currency
          ? money(p.cost, p.currency)
          : "not available (mixed or unknown currency)",
      ],
    );
    // The one sum in this table, and only when both sides are in the same currency.
    if (numbers.orders.available && p.currency?.toUpperCase() === shopCurrency)
      rows.push([
        "Left on tees, before Stripe fees and refunds",
        money(numbers.orders.value.teeRevenue - p.cost, shopCurrency),
      ]);
    rows.push([
      "Median time from payment to printer",
      p.medianHandoffSeconds === null
        ? "no orders to measure"
        : duration(p.medianHandoffSeconds),
    ]);
  } else rows.push(["Printer", na(numbers.printer.reason)]);
  rows.push(
    [
      "Shop list size",
      numbers.waitlist.shop.available
        ? String(numbers.waitlist.shop.value)
        : na(numbers.waitlist.shop.reason),
    ],
    [
      "Kit waitlist size",
      numbers.waitlist.kit.available
        ? String(numbers.waitlist.kit.value)
        : na(numbers.waitlist.kit.reason),
    ],
  );
  if (numbers.mergeRequests.available) {
    const m = numbers.mergeRequests.value;
    rows.push(
      ["Changes merged", String(m.merged)],
      [
        "Changes waiting",
        `${m.open} (${m.waitingOnOwner} marked for the owner)`,
      ],
    );
  } else rows.push([requestsLabel(numbers), na(numbers.mergeRequests.reason)]);
  const jobs = Object.entries(numbers.jobs);
  if (!jobs.length) rows.push(["Job runs", "none recorded in the journal"]);
  for (const [job, counts] of jobs.sort())
    rows.push([
      `Job: ${job}`,
      Object.entries(counts)
        .sort()
        .map(([key, value]) => `${key} ${value}`)
        .join(", "),
    ]);
  return [
    `| ${numbers.period.label} | |`,
    "| --- | --- |",
    ...rows.map(([label, value]) => `| ${label} | ${value} |`),
  ].join("\n");
}

export type Fact = { key: string; value: number; source: string };

/**
 * The facts the daily log job may write from. Counts only: no money, and
 * nothing that came from a customer. Each fact names its source so a log
 * entry can cite it.
 */
export function summaryFacts(numbers: Numbers): {
  facts: Fact[];
  unavailable: string[];
} {
  const facts: Fact[] = [];
  const missing: string[] = [];
  const label = numbers.period.label;
  if (numbers.orders.available) {
    const o = numbers.orders.value;
    const source = `Stripe, ${label}`;
    facts.push(
      { key: "orders.kits", value: o.kits, source },
      { key: "orders.tee_orders", value: o.teeOrders, source },
      { key: "orders.tees", value: o.tees, source },
      { key: "orders.refunds", value: o.refunds, source },
    );
  } else missing.push(`orders: ${numbers.orders.reason}`);
  if (numbers.printer.available) {
    const p = numbers.printer.value;
    const source = `Printful, ${label}`;
    facts.push(
      { key: "printer.received", value: p.received, source },
      { key: "printer.waiting_on_owner", value: p.waiting, source },
      { key: "printer.shipped", value: p.shipped, source },
      { key: "printer.failed", value: p.failed, source },
    );
    if (p.medianHandoffSeconds !== null)
      facts.push({
        key: "printer.median_seconds_from_payment",
        value: p.medianHandoffSeconds,
        source: `Stripe and Printful, ${label}`,
      });
  } else missing.push(`printer: ${numbers.printer.reason}`);
  for (const [name, list] of [
    ["shop", numbers.waitlist.shop],
    ["kit", numbers.waitlist.kit],
  ] as const)
    if (list.available)
      facts.push({
        key: `waitlist.${name}`,
        value: list.value,
        source: "Resend, now",
      });
    else missing.push(`waitlist.${name}: ${list.reason}`);
  if (numbers.mergeRequests.available) {
    const m = numbers.mergeRequests.value;
    const source = `${hostName(numbers)}, ${label}`;
    facts.push(
      { key: "changes.merged", value: m.merged, source },
      { key: "changes.waiting", value: m.open, source },
      { key: "changes.waiting_on_owner", value: m.waitingOnOwner, source },
    );
  } else
    missing.push(`${requestWord(numbers)}s: ${numbers.mergeRequests.reason}`);
  for (const [job, counts] of Object.entries(numbers.jobs))
    for (const [key, value] of Object.entries(counts))
      facts.push({
        key: `job.${job}.${key}`,
        value,
        source: `journal, ${label}`,
      });
  return { facts, unavailable: missing };
}
