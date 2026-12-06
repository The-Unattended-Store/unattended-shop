/**
 * The live window's words. Plain functions with nothing imported, so the
 * browser and the server share them.
 */

export const ACTIVITY_KINDS = ["view", "bag", "order", "check"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** One line of the live window, as the browser is given it. */
export type FeedEvent = {
  /** When it happened: an ISO date and time. */
  at: string;
  kind: ActivityKind;
  /** "Auckland, NZ" or "New Zealand". Null when no place is shown. */
  place: string | null;
  /** The design it is about, with its page on the site. */
  product: { name: string; href: string } | null;
  /** How many items an order held. */
  quantity: number | null;
};

export type Feed = {
  /** Newest first. */
  events: FeedEvent[];
  /** Design pages opened in the last hour. */
  viewsLastHour: number;
};

const MINUTE = 60_000;
/** A page opened this recently is still being looked at, near enough. */
const STILL_LOOKING_MS = 3 * MINUTE;

/** "now", "4m ago", "3h ago", "2d ago". A clock that is slightly out never shows the future. */
export function ago(at: string, now: number): string {
  const minutes = Math.floor(Math.max(0, now - Date.parse(at)) / MINUTE);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / (60 * 24))}d ago`;
}

/**
 * The sentence for one event, in two parts so the design's name can sit
 * between them as a link. It says only what the row says: "is looking" turns
 * into "looked" once the visit is a few minutes old.
 */
export function sentence(
  event: FeedEvent,
  now: number,
): { before: string; after: string; tag: string } {
  const who = event.place ? `Someone in ${event.place}` : "Someone";
  switch (event.kind) {
    case "view":
      return {
        before:
          now - Date.parse(event.at) < STILL_LOOKING_MS
            ? `${who} is looking at `
            : `${who} looked at `,
        after: "",
        tag: "view",
      };
    case "bag":
      return { before: `${who} put `, after: " in their bag", tag: "bag" };
    case "order":
      return event.product
        ? { before: "An order came in for ", after: "", tag: "order" }
        : {
            before:
              event.quantity && event.quantity > 1
                ? `An order came in: ${event.quantity} items`
                : "An order came in",
            after: "",
            tag: "order",
          };
    case "check":
      return {
        before: "The harness ran its hourly check of the orders",
        after: "",
        tag: "harness",
      };
  }
}

const text = (value: unknown, max: number) =>
  typeof value === "string" && value.length > 0 && value.length <= max
    ? value
    : null;

/**
 * Reads what /api/activity answered. Anything that is not exactly the shape
 * above is dropped, so a bad answer shows as a quiet window and never as
 * broken text.
 */
export function readFeed(value: unknown): Feed | null {
  if (!value || typeof value !== "object") return null;
  const { events, viewsLastHour } = value as Record<string, unknown>;
  if (!Array.isArray(events)) return null;
  const read: FeedEvent[] = [];
  for (const entry of events) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    const at = text(row.at, 40);
    const kind = ACTIVITY_KINDS.find((known) => known === row.kind);
    if (!at || !kind || Number.isNaN(Date.parse(at))) continue;
    const product = (row.product ?? null) as Record<string, unknown> | null;
    const name = product && text(product.name, 120);
    const href = product && text(product.href, 120);
    const linked =
      name && href && /^\/[a-z0-9/-]*$/.test(href) ? { name, href } : null;
    // A view or a bag line is about a design; without one it says nothing.
    if ((kind === "view" || kind === "bag") && !linked) continue;
    read.push({
      at,
      kind,
      place: text(row.place, 80),
      product: linked,
      quantity:
        typeof row.quantity === "number" && Number.isInteger(row.quantity)
          ? row.quantity
          : null,
    });
  }
  return {
    events: read,
    viewsLastHour:
      typeof viewsLastHour === "number" && viewsLastHour > 0
        ? Math.floor(viewsLastHour)
        : 0,
  };
}
