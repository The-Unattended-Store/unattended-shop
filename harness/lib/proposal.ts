import type { Harness, Job } from "./job";

/**
 * Checks shared by everything that pushes a proposal branch. A runtime's own
 * command rules match on the start of a command, which cannot tell
 * `harness/x` from `harness/x:main`. These checks can, so the push itself
 * always goes through them.
 */
type Repository = Harness["config"]["repository"];

/** Whether `file` is `target` itself or inside the folder `target`. */
export const within = (file: string, target: string) =>
  file === target || file.startsWith(`${target.replace(/\/+$/, "")}/`);

/** Why `branch` may not be used for a proposal, or null when it may. */
export function branchProblem(
  branch: string,
  repository: Repository,
): string | null {
  const prefix = repository.proposal_prefix;
  if (
    !branch.startsWith(prefix) ||
    !/^[a-z0-9][a-z0-9._-]{0,80}$/.test(branch.slice(prefix.length)) ||
    branch.includes("..")
  )
    return `the branch must be ${prefix} followed by lower-case letters, numbers, dots or hyphens`;
  if (branch === repository.main_branch) return "the branch is the main branch";
  return null;
}

/**
 * The main branch's commit as the repository host reports it, read from the
 * output of `git ls-remote origin refs/heads/<main>`. Null when the answer is
 * not exactly one line for exactly that branch.
 *
 * The local copy of the main branch (`origin/<main>`) is not used for the
 * check: a sandboxed command can still move git's own pointers, and a moved
 * pointer would hide changes from the comparison.
 */
export function remoteMainCommit(
  lsRemote: string,
  repository: Repository,
): string | null {
  const lines = lsRemote.split("\n").filter(Boolean);
  if (lines.length !== 1) return null;
  const match = /^([0-9a-f]{40}|[0-9a-f]{64})\t(\S+)$/.exec(lines[0]);
  return match && match[2] === `refs/heads/${repository.main_branch}`
    ? match[1]
    : null;
}

export type PushPlan = {
  /** Reasons nothing may be pushed. When this is not empty, `command` is null. */
  problems: string[];
  /** The one command to run, as a list of words, or null. */
  command: string[] | null;
};

/**
 * Works out the push for a proposal an agent committed itself. The branch
 * must be a proposal branch and the one checked out, the working tree must be
 * clean, and every file the branch changes must be one the job may write.
 */
export function planPush(input: {
  job: Job | undefined;
  repository: Repository;
  branch: string;
  /** The branch checked out now. */
  current: string;
  /** Files that differ between the main branch and this one. */
  changed: string[];
  /** Files changed but not committed. */
  uncommitted: string[];
}): PushPlan {
  const { job, repository, branch } = input;
  const problems: string[] = [];
  if (!job?.may.some((p) => p.capability === "repo.propose"))
    problems.push(`${job?.id ?? "that"} is not a job that proposes`);
  const bad = branchProblem(branch, repository);
  if (bad) problems.push(bad);
  else if (input.current !== branch)
    problems.push(`${branch} is not the branch that is checked out`);
  const writable =
    job?.may.find((p) => p.capability === "repo.write")?.values ?? [];
  if (!input.changed.length) problems.push("the branch changes no file");
  for (const file of input.changed)
    if (!writable.some((target) => within(file, target)))
      problems.push(`${file} changed, and this job may not change it`);
  if (input.uncommitted.length)
    problems.push(
      `there are changes that are not committed: ${input.uncommitted.join(", ")}`,
    );
  return problems.length
    ? { problems, command: null }
    : {
        problems,
        // Both sides are spelled out, so the push can land nowhere else.
        command: [
          "git",
          "push",
          "-u",
          "origin",
          `refs/heads/${branch}:refs/heads/${branch}`,
        ],
      };
}
