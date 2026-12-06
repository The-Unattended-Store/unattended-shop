/**
 * Days and weeks in the shop's own timezone, with no date library. A "day"
 * for the shop is midnight to midnight where the shop is, not in UTC.
 */
export type Period = {
  label: string;
  /** Inclusive start, exclusive end. */
  from: Date;
  to: Date;
};

const parts = (date: Date, zone: string) => {
  const map: Record<string, number> = {};
  for (const part of new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date))
    if (part.type !== "literal") map[part.type] = Number(part.value);
  return map;
};

/** The instant at which the given calendar date begins in the zone. */
export function zonedMidnight(
  year: number,
  month: number,
  day: number,
  zone: string,
): Date {
  const target = Date.UTC(year, month - 1, day);
  let guess = target;
  // Two passes settle it even across a daylight-saving change.
  for (let pass = 0; pass < 3; pass += 1) {
    const p = parts(new Date(guess), zone);
    const shown = Date.UTC(
      p.year,
      p.month - 1,
      p.day,
      p.hour,
      p.minute,
      p.second,
    );
    guess -= shown - target;
  }
  return new Date(guess);
}

/** "2026-11-17" for an instant, in the zone. */
export function zonedDate(date: Date, zone: string): string {
  const p = parts(date, zone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const WEEK = /^(\d{4})-W(\d{2})$/;

/** One calendar day in the zone. `day` is "2026-11-17", or "yesterday" / "today". */
export function dayPeriod(day: string, zone: string, now = new Date()): Period {
  let label = day;
  if (day === "today" || day === "yesterday") {
    const today = DAY.exec(zonedDate(now, zone))!;
    const start = zonedMidnight(+today[1], +today[2], +today[3], zone);
    label =
      day === "today"
        ? zonedDate(start, zone)
        : zonedDate(new Date(start.getTime() - 12 * 3600_000), zone);
  }
  const match = DAY.exec(label);
  if (!match)
    throw new Error(`Not a day: ${day}. Use 2026-11-17, today or yesterday.`);
  const [y, m, d] = [+match[1], +match[2], +match[3]];
  const from = zonedMidnight(y, m, d, zone);
  // Midday tomorrow, then back to that day's midnight: safe across clock changes.
  const next = new Date(from.getTime() + 36 * 3600_000);
  const n = DAY.exec(zonedDate(next, zone))!;
  return { label, from, to: zonedMidnight(+n[1], +n[2], +n[3], zone) };
}

/** The Monday that starts ISO week `week` of `year`, as year, month, day. */
function isoWeekMonday(year: number, week: number): [number, number, number] {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const weekday = jan4.getUTCDay() || 7;
  const monday = new Date(
    jan4.getTime() + ((week - 1) * 7 - (weekday - 1)) * 86400_000,
  );
  return [
    monday.getUTCFullYear(),
    monday.getUTCMonth() + 1,
    monday.getUTCDate(),
  ];
}

/** The ISO week label ("2026-W47") of a calendar date. */
export function isoWeekLabel(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / 86400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Monday to Sunday in the zone. `week` is "2026-W47", or "last" for the week before this one. */
export function weekPeriod(
  week: string,
  zone: string,
  now = new Date(),
): Period {
  let label = week;
  if (week === "last") {
    const today = DAY.exec(
      zonedDate(new Date(now.getTime() - 7 * 86400_000), zone),
    )!;
    label = isoWeekLabel(+today[1], +today[2], +today[3]);
  }
  const match = WEEK.exec(label);
  if (!match || +match[2] < 1 || +match[2] > 53)
    throw new Error(`Not a week: ${week}. Use 2026-W47 or last.`);
  const [y, m, d] = isoWeekMonday(+match[1], +match[2]);
  const from = zonedMidnight(y, m, d, zone);
  const end = new Date(Date.UTC(y, m - 1, d + 7));
  return {
    label,
    from,
    to: zonedMidnight(
      end.getUTCFullYear(),
      end.getUTCMonth() + 1,
      end.getUTCDate(),
      zone,
    ),
  };
}

export const unix = (date: Date) => Math.floor(date.getTime() / 1000);
