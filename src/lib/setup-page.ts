/**
 * The setup page is for the owner's own machine while the shop is being
 * built. It is shown only by the development server, to a browser on the
 * same machine. A deployed site, a production build and a request from
 * anywhere else all get "not found".
 */
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
/** The addresses a request from this same machine arrives from. */
const LOOPBACK = /^(127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/;

export const setupPageAllowed = (
  nodeEnv: string | undefined,
  host: string | null | undefined,
  forwardedFor?: string | null,
): boolean =>
  nodeEnv === "development" &&
  typeof host === "string" &&
  LOCAL.test(host.trim().toLowerCase()) &&
  // The development server notes where each request came from. Anything
  // that came from another machine, or through a proxy or a tunnel, is refused.
  (forwardedFor ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .every((address) => LOOPBACK.test(address));
