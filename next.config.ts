import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

/**
 * Google Analytics is the one exception to "everything from this site", and
 * only when GA_MEASUREMENT_ID is set when the site is built. Its script is
 * loaded only for a visitor who says OK (src/components/SiteAnalytics.tsx).
 */
const google = /^G-[A-Z0-9]{4,20}$/i.test(
  process.env.GA_MEASUREMENT_ID?.trim() ?? "",
);
const googleScript = google ? " https://www.googletagmanager.com" : "";
const googleSend = google
  ? " https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com"
  : "";

/**
 * Content Security Policy. Everything is served from this site: no third-party
 * scripts, fonts or trackers, apart from Google Analytics when it is set up
 * (above). 'unsafe-inline' is needed for the small inline
 * scripts Next.js writes into statically rendered pages (a nonce would force
 * every page to render on each request). Checkout is a full-page move to
 * Stripe's own site, so Stripe needs no entry here. The site chat posts to this
 * site's own /api/chat, and the server calls the AI provider, so the chat needs
 * no entry either.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}${googleScript}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob:${googleSend}`,
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}${googleSend}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), browsing-topics=(), payment=(), usb=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default config;
