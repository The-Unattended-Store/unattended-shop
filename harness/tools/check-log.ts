/**
 * The log check. The daily log job may not open a merge request unless this
 * passes, and it is run again before anything is merged.
 *
 * It enforces three things that a prompt alone cannot guarantee:
 *   1. every entry says where its fact came from;
 *   2. nothing in an entry can identify a customer or an order;
 *   3. history is append-only: old entries are never changed or removed.
 */
export type LogCheckOptions = {
  /** Job ids that may sign an entry, besides "human". */
  jobIds: readonly string[];
  now?: Date;
  /** The most new entries one change may add. */
  maxNew?: number;
  /** When true, new entries must be signed by a job, not "human". */
  byJob?: boolean;
};

const ISO_WITH_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Patterns that have no business in a public log line. */
const PRIVATE: [RegExp, string][] = [
  [/[^\s@]+@[^\s@]+\.[^\s@]{2,}/, "an email address"],
  [
    /\b(?:cs|pi|ch|cus|in|re|evt|po)_(?:test_|live_)?[A-Za-z0-9]{6,}/,
    "a payment reference",
  ],
  [/\bDEMO-[0-9A-F]{8}\b/, "an order reference"],
  [/#\s?\d{4,}/, "an order number"],
  [/(?:\+?\d[\s-]?){8,}/, "a phone or tracking number"],
  [/https?:\/\//i, "a link"],
  [
    /\b(?:[Mm]r|[Mm]rs|[Mm]s|[Mm]iss|[Dd]r)\.?\s+[A-Z][a-z]+/,
    "a person's name",
  ],
  [
    /\b\d{1,5}\s+[A-Z][a-z]+\s+(?:street|st|road|rd|avenue|ave|drive|dr|lane|place|crescent|terrace)\b/i,
    "a street address",
  ],
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function entriesOf(value: unknown): unknown[] | null {
  return isObject(value) && Array.isArray(value.entries) ? value.entries : null;
}

/** The problems with one entry. `label` says which entry in messages. */
export function checkEntry(
  entry: unknown,
  label: string,
  options: LogCheckOptions,
): string[] {
  const errors: string[] = [];
  if (!isObject(entry)) return [`${label}: not an entry`];
  for (const key of Object.keys(entry))
    if (!["at", "job", "text", "asked", "source"].includes(key))
      errors.push(`${label}: unknown field "${key}"`);
  const now = options.now ?? new Date();
  if (
    typeof entry.at !== "string" ||
    !ISO_WITH_OFFSET.test(entry.at) ||
    Number.isNaN(Date.parse(entry.at))
  )
    errors.push(`${label}: "at" must be a full date and time with an offset`);
  else if (Date.parse(entry.at) > now.getTime() + 86_400_000)
    errors.push(`${label}: dated in the future`);
  if (
    typeof entry.job !== "string" ||
    !(entry.job === "human" || options.jobIds.includes(entry.job))
  )
    errors.push(`${label}: "job" must be "human" or a job id`);
  if (entry.asked !== undefined && typeof entry.asked !== "boolean")
    errors.push(`${label}: "asked" must be true or false`);
  if (typeof entry.source !== "string" || entry.source.trim().length < 4)
    errors.push(
      `${label}: no source. Every entry must say where its fact came from`,
    );
  if (typeof entry.text !== "string" || entry.text.trim().length < 4)
    errors.push(`${label}: no text`);
  else {
    if (entry.text.length > 200)
      errors.push(`${label}: longer than 200 characters`);
    if (/[\r\n\t]/.test(entry.text)) errors.push(`${label}: must be one line`);
    for (const [pattern, what] of PRIVATE)
      if (pattern.test(entry.text)) errors.push(`${label}: contains ${what}`);
  }
  return errors;
}

/**
 * Checks the whole log file. `previous` is the file as it is on the main
 * branch (null when there is nothing to compare with). Returns every problem;
 * an empty list means the change may be proposed.
 */
export function checkLog(
  current: unknown,
  previous: unknown | null,
  options: LogCheckOptions,
): string[] {
  const now = entriesOf(current);
  if (!now) return ['the log file must be { "entries": [ ... ] }'];
  const errors: string[] = [];
  if (isObject(current))
    for (const key of Object.keys(current))
      if (key !== "entries") errors.push(`unknown top-level field "${key}"`);
  now.forEach((entry, index) =>
    errors.push(...checkEntry(entry, `entry ${index + 1}`, options)),
  );
  if (previous === null) return errors;

  const before = entriesOf(previous);
  if (!before)
    return [...errors, "the earlier version of the log could not be read"];
  // Append-only: the old entries must still be there, in order, unchanged.
  before.forEach((old, index) => {
    if (JSON.stringify(now[index]) !== JSON.stringify(old))
      errors.push(
        `entry ${index + 1}: an existing entry was changed, moved or removed`,
      );
  });
  const added = now.slice(before.length);
  const maxNew = options.maxNew ?? 5;
  if (added.length > maxNew)
    errors.push(
      `${added.length} new entries; at most ${maxNew} may be added at once`,
    );
  const last = before.length
    ? Date.parse(
        String((before[before.length - 1] as Record<string, unknown>).at),
      )
    : 0;
  added.forEach((entry, index) => {
    const label = `new entry ${index + 1}`;
    if (!isObject(entry)) return;
    if (options.byJob && entry.job === "human")
      errors.push(`${label}: a job must sign its own entries, not "human"`);
    if (typeof entry.at === "string" && Date.parse(entry.at) < last)
      errors.push(`${label}: dated before the last existing entry`);
  });
  return errors;
}
