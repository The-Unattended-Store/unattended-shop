import { stripeList } from "../lib/sources";

/**
 * The health check. A plain script, no agent: it costs nothing to run and
 * cannot be talked into anything. It only looks. It never changes the site,
 * never creates a payment and never fakes an order.
 *
 * If a check cannot run at all, that is a failure, not a pass.
 */
type Env = Record<string, string | undefined>;

export type Check = { name: string; ok: boolean; detail: string };
export type HealthResult = {
  ok: boolean;
  url: string;
  mode: string;
  checks: Check[];
};

export type HealthOptions = {
  /** The site's address, no trailing slash. */
  url: string;
  /** The shop's name, which the home page must show. */
  shopName: string;
  /** If given, the site must be in this mode: demo, test or live. */
  expectMode?: string;
  /** A product id and size for the valid-bag probe (demo mode only). */
  probe: { productId: string; size: string };
  /** A country the shop ships to, for the two bag probes. */
  country: string;
  env: Env;
  fetchImpl?: typeof fetch;
  now?: Date;
  /** Checks added by packs, each a name and something to run. */
  extra?: { name: string; run: () => Promise<[boolean, string]> }[];
};

export async function runHealth(options: HealthOptions): Promise<HealthResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const base = options.url.replace(/\/+$/, "");
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => {
    checks.push({ name, ok, detail });
  };
  const call = async (path: string, init: RequestInit = {}) => {
    const response = await fetchImpl(`${base}${path}`, {
      ...init,
      headers: {
        "User-Agent": "unattended-harness/1.0 health",
        ...(init.headers ?? {}),
      },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    return { status: response.status, text: await response.text() };
  };
  /** Runs one check; an exception counts as a failure with a plain reason. */
  const check = async (name: string, run: () => Promise<[boolean, string]>) => {
    try {
      const [ok, detail] = await run();
      add(name, ok, detail);
    } catch {
      add(name, false, "could not be reached");
    }
  };

  let mode = "unknown";
  let holding = false;
  await check("health report", async () => {
    const { status, text } = await call("/api/health");
    if (status !== 200) return [false, `answered ${status}`];
    const report = JSON.parse(text) as {
      ok?: boolean;
      mode?: string;
      holding?: boolean;
    };
    mode = String(report.mode);
    holding = report.holding === true;
    if (report.ok !== true) return [false, "did not report ok"];
    if (mode === "misconfigured")
      return [false, "a payment key is set but unusable"];
    if (options.expectMode && mode !== options.expectMode)
      return [false, `mode is ${mode}, expected ${options.expectMode}`];
    return [true, `mode ${mode}${holding ? ", holding page" : ""}`];
  });

  await check("home page", async () => {
    const { status, text } = await call("/");
    return [
      status === 200 &&
        text.toLowerCase().includes(options.shopName.toLowerCase()),
      `answered ${status}`,
    ];
  });

  if (!holding)
    for (const path of ["/kit", "/log", "/shop"])
      await check(`page ${path}`, async () => {
        const { status } = await call(path);
        return [status === 200, `answered ${status}`];
      });

  const post = (body: unknown) =>
    call("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  await check("checkout refuses a bad bag", async () => {
    const { status } = await post({
      lines: [{ productId: "no-such-product", size: "M", quantity: 1 }],
      country: options.country,
    });
    const expected = holding ? 503 : 400;
    return [status === expected, `answered ${status}, expected ${expected}`];
  });
  // A valid bag is only tried in demo mode, where nothing is created at Stripe.
  if (mode === "demo" && !holding)
    await check("checkout accepts a good bag (demo)", async () => {
      const { status, text } = await post({
        lines: [{ ...options.probe, quantity: 1 }],
        country: options.country,
      });
      return [
        status === 200 && /"mode":"demo"/.test(text),
        `answered ${status}`,
      ];
    });

  await check("payment webhook refuses an unsigned call", async () => {
    const { status } = await call("/api/stripe/webhook", {
      method: "POST",
      body: "{}",
    });
    if (status === 400) return [true, "configured, and refuses unsigned calls"];
    // Not configured is fine while the shop is in demo mode, and a fault otherwise.
    if (status === 503) return [mode === "demo", "not configured"];
    return [false, `answered ${status}`];
  });

  await check("download refuses a bad link", async () => {
    const { status } = await call("/api/kit/download?key=not.a-real-key");
    return [status === 403, `answered ${status}, expected 403`];
  });

  // Only when the harness holds a (read-only) Stripe key.
  if (options.env.HARNESS_STRIPE_KEY?.trim())
    await check("Stripe delivered its webhooks", async () => {
      const since =
        Math.floor((options.now ?? new Date()).getTime() / 1000) - 86_400;
      const failed = await stripeList(
        "/v1/events",
        `delivery_success=false&created%5Bgte%5D=${since}`,
        options.env,
        fetchImpl,
      );
      if (!failed.available) return [false, failed.reason];
      return [
        failed.value.length === 0,
        `${failed.value.length} undelivered in the last day`,
      ];
    });

  for (const extra of options.extra ?? []) await check(extra.name, extra.run);

  // Only when the scheduler holds the sweep secret (the print-on-demand pack).
  const cron = options.env.HARNESS_CRON_SECRET?.trim();
  if (cron)
    await check("paid tee orders are at the printer", async () => {
      const { status, text } = await call("/api/harness/sweep", {
        method: "POST",
        headers: { Authorization: `Bearer ${cron}` },
      });
      if (status !== 200) return [false, `the sweep answered ${status}`];
      const report = JSON.parse(text) as {
        ok?: boolean;
        configured?: boolean;
        checked?: number;
        handedOff?: number;
        toConfirm?: number;
        problems?: { kind: string; ageHours: number; detail: string }[];
      };
      if (!report.configured)
        return [true, "the printer is not connected, so nothing was checked"];
      const problems = (report.problems ?? []).map(
        (problem) =>
          `${problem.kind} (${problem.ageHours}h): ${problem.detail}`,
      );
      return [
        report.ok === true,
        problems.length
          ? problems.join("; ")
          : `${report.checked} checked, ${report.handedOff} handed off just now, ${report.toConfirm} waiting for you to confirm`,
      ];
    });

  return { ok: checks.every((item) => item.ok), url: base, mode, checks };
}

export const healthLines = (result: HealthResult): string[] => [
  ...result.checks.map(
    (item) => `${item.ok ? "✓" : "✗"} ${item.name}: ${item.detail}`,
  ),
  result.ok ? `\nHealthy: ${result.url}` : `\nNOT HEALTHY: ${result.url}`,
];
