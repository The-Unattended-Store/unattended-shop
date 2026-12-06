/**
 * Basic fixed-window rate limiting held in memory.
 *
 * This is a first line of defence, not a guarantee: on Vercel each warm
 * function instance keeps its own counters, so a determined client spread
 * across instances can exceed the limit. It stops casual hammering of the
 * checkout and sign-up routes. For a hard limit, add Vercel's firewall rate
 * limiting or a shared store later.
 */
type Window = { count: number; resetAt: number };
export type RateLimitResult = { ok: boolean; retryAfterSeconds: number };

const MAX_TRACKED_KEYS = 5000;

export function createRateLimiter(limit: number, windowMs: number) {
  const windows = new Map<string, Window>();
  return {
    check(key: string, now: number = Date.now()): RateLimitResult {
      const current = windows.get(key);
      if (!current || current.resetAt <= now) {
        if (windows.size >= MAX_TRACKED_KEYS) {
          for (const [k, w] of windows) if (w.resetAt <= now) windows.delete(k);
          if (windows.size >= MAX_TRACKED_KEYS) windows.clear();
        }
        windows.set(key, { count: 1, resetAt: now + windowMs });
        return { ok: true, retryAfterSeconds: 0 };
      }
      current.count += 1;
      if (current.count <= limit) return { ok: true, retryAfterSeconds: 0 };
      return {
        ok: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((current.resetAt - now) / 1000),
        ),
      };
    },
    reset() {
      windows.clear();
    },
  };
}

/**
 * The caller's address for rate limiting. Vercel sets x-forwarded-for itself
 * and overwrites anything the client sent, so the first entry is trustworthy
 * there. Elsewhere everyone shares one bucket rather than trusting a header
 * the client controls.
 */
export function clientKey(
  headers: Headers,
  env: Record<string, string | undefined> = process.env,
): string {
  if (env.VERCEL !== "1") return "shared";
  const first = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return first && first.length <= 64 ? first : "unknown";
}

/** Ten checkout attempts a minute is far more than a real shopper needs. */
export const checkoutLimiter = createRateLimiter(10, 60_000);
export const signupLimiter = createRateLimiter(5, 60_000);
/** Sign-in links: three to one address in a quarter of an hour, and a ceiling for the whole shop. */
export const linkPerAddressLimiter = createRateLimiter(3, 15 * 60_000);
export const linkCeilingLimiter = createRateLimiter(120, 60 * 60_000);
/** Guesses at one address's emailed code: five in half an hour, right or wrong. */
export const codeTryLimiter = createRateLimiter(5, 30 * 60_000);
/** Each download asks Stripe a question, so it is limited like checkout. */
export const downloadLimiter = createRateLimiter(10, 60_000);
/** What one browser may tell the live window. A real visit sends a handful. */
export const activityLimiter = createRateLimiter(20, 60_000);
