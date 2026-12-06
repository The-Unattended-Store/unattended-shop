import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from "node:fs";
import path from "node:path";

/**
 * The journal: one line of facts per job run, kept on the private `ops`
 * branch. It is how one job knows what another did, and it is the audit
 * trail of what the harness did.
 *
 * A line holds numbers and references only. There is nowhere in it to put a
 * sentence, an email address or anything a customer wrote. That is the point:
 * the public shop log is written from the journal, so nothing a stranger
 * wrote can reach the homepage through it.
 */
export type JournalLine = {
  /** ISO time the run finished. */
  at: string;
  job: string;
  run: "ok" | "failed" | "nothing-to-do";
  /** Named counts, e.g. { "emails.sorted": 3, "drafts.saved": 2 }. Whole numbers only. */
  counts: Record<string, number>;
  /** Pointers to things outside the journal, e.g. "mr:14", "pipeline:881". */
  refs: string[];
};

const JOB = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const COUNT_KEY = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/;
const REF =
  /^(mr|issue|pipeline|commit|check):[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/;

/** Returns the problems with a line; an empty list means it may be written. */
export function validateJournalLine(input: unknown): string[] {
  const errors: string[] = [];
  if (!input || typeof input !== "object" || Array.isArray(input))
    return ["a journal line must be an object"];
  const line = input as Record<string, unknown>;
  for (const key of Object.keys(line))
    if (!["at", "job", "run", "counts", "refs"].includes(key))
      errors.push(`"${key}" is not a journal field`);
  if (typeof line.at !== "string" || Number.isNaN(Date.parse(line.at)))
    errors.push("at must be an ISO time");
  if (typeof line.job !== "string" || !JOB.test(line.job))
    errors.push("job must be a job id");
  if (!["ok", "failed", "nothing-to-do"].includes(line.run as string))
    errors.push("run must be ok, failed or nothing-to-do");
  const counts = line.counts;
  if (!counts || typeof counts !== "object" || Array.isArray(counts))
    errors.push("counts must be a set of named numbers");
  else {
    const entries = Object.entries(counts as Record<string, unknown>);
    if (entries.length > 30) errors.push("too many counts");
    for (const [key, value] of entries) {
      if (!COUNT_KEY.test(key) || key.length > 48)
        errors.push(
          `count name "${key}" must be short lower-case words joined by dots`,
        );
      if (
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > 1e9
      )
        errors.push(`count "${key}" must be a whole number, 0 or more`);
    }
  }
  if (!Array.isArray(line.refs)) errors.push("refs must be a list");
  else {
    if (line.refs.length > 20) errors.push("too many refs");
    for (const ref of line.refs)
      if (typeof ref !== "string" || !REF.test(ref))
        errors.push(
          `ref "${String(ref)}" must look like mr:14 or pipeline:881`,
        );
  }
  return errors;
}

const fileFor = (dir: string, at: string) =>
  path.join(dir, "journal", `${at.slice(0, 7)}.jsonl`);

/** Adds one line. Throws, and writes nothing, if the line is not valid. */
export function appendJournal(dir: string, line: JournalLine): string {
  const errors = validateJournalLine(line);
  if (errors.length)
    throw new Error(`journal line refused: ${errors.join("; ")}`);
  const at = new Date(line.at).toISOString();
  const file = fileFor(dir, at);
  mkdirSync(path.dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify({ ...line, at })}\n`);
  return file;
}

/** Every valid line between two instants, oldest first. Lines that fail the check are skipped. */
export function readJournal(dir: string, from: Date, to: Date): JournalLine[] {
  const folder = path.join(dir, "journal");
  if (!existsSync(folder)) return [];
  const lines: JournalLine[] = [];
  for (const name of readdirSync(folder)
    .filter((file) => /^\d{4}-\d{2}\.jsonl$/.test(file))
    .sort())
    for (const text of readFileSync(path.join(folder, name), "utf8").split(
      "\n",
    )) {
      if (!text.trim()) continue;
      try {
        const line = JSON.parse(text) as JournalLine;
        if (validateJournalLine(line).length) continue;
        const at = Date.parse(line.at);
        if (at >= from.getTime() && at < to.getTime()) lines.push(line);
      } catch {
        // A damaged line is ignored, not trusted.
      }
    }
  return lines.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

/** Adds up every count, per job, across a set of lines. */
export function sumCounts(
  lines: readonly JournalLine[],
): Record<string, Record<string, number>> {
  const totals: Record<string, Record<string, number>> = {};
  for (const line of lines) {
    const job = (totals[line.job] ??= {});
    job[`runs.${line.run}`] = (job[`runs.${line.run}`] ?? 0) + 1;
    for (const [key, value] of Object.entries(line.counts))
      job[key] = (job[key] ?? 0) + value;
  }
  return totals;
}

/**
 * Commits and pushes the journal folder, when it is a git checkout of the
 * ops branch. Returns a sentence saying what happened. The journal is private
 * and pushing it does not deploy the site.
 */
export function syncJournal(dir: string): string {
  if (!existsSync(path.join(dir, ".git")))
    return `${dir} is not a git checkout, so nothing was pushed. See harness/runbooks/journal.md.`;
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", dir, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  git("add", "journal");
  if (!git("status", "--porcelain", "journal"))
    return "Nothing new in the journal.";
  git("commit", "-q", "-m", "journal: record job runs");
  git("pull", "-q", "--rebase");
  git("push", "-q");
  return "Journal pushed.";
}
