/**
 * Read-only connections used by the harness scripts.
 *
 * These are deliberately separate from the keys the shop's own server holds.
 * The harness gets keys that can only read:
 *
 *   HARNESS_STRIPE_KEY      a Stripe restricted key (rk_...) with read access
 *   the printer's own       named by the supplier's reader, when the kit holds one
 *   HARNESS_GITLAB_TOKEN    a GitLab token that cannot push to the main branch
 *   HARNESS_GITHUB_TOKEN    the same for GitHub: read access to pull requests only
 *   RESEND_API_KEY          to count the waitlists
 *
 * Every function here returns "not available" with a reason when its key is
 * missing or the service does not answer. Nothing ever fills a gap with a
 * guess.
 */
import { ORDER_READER } from "../../src/lib/fulfilment/kit-suppliers";
import type { SupplierOrder } from "../../src/lib/fulfilment/types";

type Env = Record<string, string | undefined>;

export type Source<T> =
  { available: true; value: T } | { available: false; reason: string };

export const unavailable = (reason: string): Source<never> => ({
  available: false,
  reason,
});

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export async function getJson(
  url: string,
  headers: Record<string, string>,
  fetchImpl: typeof fetch,
): Promise<{ status: number; body: unknown }> {
  const response = await fetchImpl(url, {
    headers: { "User-Agent": "unattended-harness/1.0", ...headers },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Judged on the status below.
  }
  return { status: response.status, body };
}

/** The harness's Stripe key, and whether it is the restricted kind it should be. */
export function harnessStripeKey(
  env: Env,
): { key: string; restricted: boolean } | null {
  const key = env.HARNESS_STRIPE_KEY?.trim() ?? "";
  if (!/^(rk|sk)_(test|live)_[A-Za-z0-9]{10,}$/.test(key)) return null;
  return { key, restricted: key.startsWith("rk_") };
}

/**
 * Lists every object from a Stripe list endpoint, following pagination.
 * `query` is already URL-encoded, e.g. "status=complete&created[gte]=1".
 */
export async function stripeList(
  path: string,
  query: string,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<Record<string, unknown>[]>> {
  const stripe = harnessStripeKey(env);
  if (!stripe) return unavailable("HARNESS_STRIPE_KEY is not set");
  const items: Record<string, unknown>[] = [];
  let after = "";
  try {
    for (let page = 0; page < 20; page += 1) {
      const { status, body } = await getJson(
        `https://api.stripe.com${path}?limit=100${query ? `&${query}` : ""}${after ? `&starting_after=${after}` : ""}`,
        { Authorization: `Bearer ${stripe.key}` },
        fetchImpl,
      );
      if (status !== 200) return unavailable(`Stripe answered ${status}`);
      const data = record(body).data;
      if (!Array.isArray(data))
        return unavailable("Stripe sent an unreadable reply");
      items.push(...data.map(record));
      if (record(body).has_more !== true || !data.length)
        return { available: true, value: items };
      after = encodeURIComponent(String(record(data[data.length - 1]).id));
    }
    return unavailable(
      "Stripe returned more than 2,000 rows; narrow the period",
    );
  } catch {
    return unavailable("Stripe could not be reached");
  }
}

/** How many contacts are in one Resend segment. */
export async function resendSegmentSize(
  segmentId: string | undefined,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<number>> {
  const key = env.RESEND_API_KEY?.trim() ?? "";
  if (!key || !segmentId?.trim())
    return unavailable("the Resend list is not connected");
  let count = 0;
  let after = "";
  try {
    for (let page = 0; page < 50; page += 1) {
      const { status, body } = await getJson(
        `https://api.resend.com/contacts?segment_id=${encodeURIComponent(segmentId.trim())}&limit=100${after ? `&after=${after}` : ""}`,
        { Authorization: `Bearer ${key}` },
        fetchImpl,
      );
      if (status !== 200) return unavailable(`Resend answered ${status}`);
      const data = record(body).data;
      if (!Array.isArray(data))
        return unavailable("Resend sent an unreadable reply");
      count += data.length;
      if (record(body).has_more !== true || !data.length)
        return { available: true, value: count };
      after = encodeURIComponent(String(record(data[data.length - 1]).id));
    }
    return unavailable(
      "the Resend list has more than 5,000 contacts; count it in Resend",
    );
  } catch {
    return unavailable("Resend could not be reached");
  }
}

export type MergeRequest = {
  iid: number;
  title: string;
  state: string;
  labels: string[];
  url: string;
};

/** Merge requests on the shop's repository: `state` is "opened" or "merged". */
export async function gitlabMergeRequests(
  state: "opened" | "merged",
  updatedAfter: Date | null,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<MergeRequest[]>> {
  const token = env.HARNESS_GITLAB_TOKEN?.trim() ?? "";
  const project = env.HARNESS_GITLAB_PROJECT?.trim() ?? "";
  if (!token || !project)
    return unavailable(
      "HARNESS_GITLAB_TOKEN or HARNESS_GITLAB_PROJECT is not set",
    );
  const host = (env.HARNESS_GITLAB_URL?.trim() || "https://gitlab.com").replace(
    /\/+$/,
    "",
  );
  try {
    const { status, body } = await getJson(
      `${host}/api/v4/projects/${encodeURIComponent(project)}/merge_requests?state=${state}&per_page=100${updatedAfter ? `&updated_after=${encodeURIComponent(updatedAfter.toISOString())}` : ""}`,
      { "PRIVATE-TOKEN": token },
      fetchImpl,
    );
    if (status !== 200 || !Array.isArray(body))
      return unavailable(`GitLab answered ${status}`);
    return {
      available: true,
      value: body.map(record).map((mr) => ({
        iid: Number(mr.iid),
        title: String(mr.title ?? ""),
        state: String(mr.state ?? ""),
        labels: Array.isArray(mr.labels) ? mr.labels.map(String) : [],
        url: String(mr.web_url ?? ""),
      })),
    };
  } catch {
    return unavailable("GitLab could not be reached");
  }
}

/**
 * Pull requests on the shop's GitHub repository, in the same shape as a
 * merge request. GitHub has no "merged" state to ask for: a merged pull
 * request is a closed one with a merge date, so those are read and kept only
 * when they were merged, and merged after `updatedAfter`.
 *
 * Written against GitHub's REST API (docs.github.com/rest/pulls). NOT YET RUN
 * AGAINST THE REAL SERVICE: tests use replies shaped like the documentation.
 */
export async function githubPullRequests(
  state: "opened" | "merged",
  updatedAfter: Date | null,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<MergeRequest[]>> {
  const token = env.HARNESS_GITHUB_TOKEN?.trim() ?? "";
  const repo = env.HARNESS_GITHUB_REPO?.trim() ?? "";
  if (!token || !repo)
    return unavailable(
      "HARNESS_GITHUB_TOKEN or HARNESS_GITHUB_REPO is not set",
    );
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo))
    return unavailable("HARNESS_GITHUB_REPO must be owner/name");
  const host = (
    env.HARNESS_GITHUB_URL?.trim() || "https://api.github.com"
  ).replace(/\/+$/, "");
  const found: MergeRequest[] = [];
  try {
    // Newest change first, so reading can stop at the first one too old to count.
    for (let page = 1; page <= 10; page += 1) {
      const { status, body } = await getJson(
        `${host}/repos/${repo}/pulls?state=${state === "opened" ? "open" : "closed"}&sort=updated&direction=desc&per_page=100&page=${page}`,
        {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        fetchImpl,
      );
      if (status !== 200 || !Array.isArray(body))
        return unavailable(`GitHub answered ${status}`);
      let tooOld = false;
      for (const pull of body.map(record)) {
        const updated = Date.parse(String(pull.updated_at ?? ""));
        if (updatedAfter && updated < updatedAfter.getTime()) {
          tooOld = true;
          break;
        }
        const mergedAt = Date.parse(String(pull.merged_at ?? ""));
        if (state === "merged") {
          if (!Number.isFinite(mergedAt)) continue;
          if (updatedAfter && mergedAt < updatedAfter.getTime()) continue;
        }
        found.push({
          iid: Number(pull.number),
          title: String(pull.title ?? ""),
          state: state === "merged" ? "merged" : "opened",
          labels: (Array.isArray(pull.labels) ? pull.labels : []).map((label) =>
            String(record(label).name ?? ""),
          ),
          url: String(pull.html_url ?? ""),
        });
      }
      if (tooOld || body.length < 100) return { available: true, value: found };
    }
    return unavailable(
      "more than 1,000 pull requests to read; count them on GitHub",
    );
  } catch {
    return unavailable("GitHub could not be reached");
  }
}

/** The code hosts the harness can read proposals from. */
export const REPOSITORY_HOSTS = ["gitlab", "github"] as const;
export type RepositoryHost = (typeof REPOSITORY_HOSTS)[number];

/** What each host calls things, and the settings its token lives in. */
export const HOST_FACTS: Record<
  RepositoryHost,
  { name: string; request: string; settings: [string, string] }
> = {
  gitlab: {
    name: "GitLab",
    request: "merge request",
    settings: ["HARNESS_GITLAB_TOKEN", "HARNESS_GITLAB_PROJECT"],
  },
  github: {
    name: "GitHub",
    request: "pull request",
    settings: ["HARNESS_GITHUB_TOKEN", "HARNESS_GITHUB_REPO"],
  },
};

export const isRepositoryHost = (value: unknown): value is RepositoryHost =>
  (REPOSITORY_HOSTS as readonly unknown[]).includes(value);

/** Proposals waiting or merged, from whichever host shop.config.json names. */
export function proposals(
  host: string,
  state: "opened" | "merged",
  updatedAfter: Date | null,
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<MergeRequest[]>> {
  if (host === "github")
    return githubPullRequests(state, updatedAfter, env, fetchImpl);
  if (host === "gitlab")
    return gitlabMergeRequests(state, updatedAfter, env, fetchImpl);
  return Promise.resolve(
    unavailable(
      `"${host}" is not a code host the harness reads: ${REPOSITORY_HOSTS.join(" or ")}`,
    ),
  );
}

/** An order as the printer has it. Nothing about a recipient is kept. */
export type PrinterOrder = SupplierOrder;

/**
 * How one supplier lists its orders for the harness, with a read-only token
 * of its own. The kit's suppliers file (src/lib/fulfilment/kit-suppliers.ts)
 * names the one this copy holds.
 */
export type OrderReader = (
  env: Env,
  fetchImpl: typeof fetch,
) => Promise<Source<PrinterOrder[]>>;

/**
 * The printer's orders, newest first, read with the harness's own read-only
 * token. Used for numbers and for order look-up. Not available when this
 * copy of the kit holds no supplier that can be read.
 */
export function printerOrders(
  env: Env,
  fetchImpl: typeof fetch = fetch,
): Promise<Source<PrinterOrder[]>> {
  return ORDER_READER
    ? ORDER_READER(env, fetchImpl)
    : Promise.resolve(
        unavailable("this copy of the kit has no printer to read"),
      );
}
