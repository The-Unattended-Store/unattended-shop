import type { Metadata, Viewport } from "next";
import CartProvider from "@/components/cart/CartProvider";
import SiteAnalytics from "@/components/SiteAnalytics";
import { liveActivity } from "@/lib/activity";
import { ownershipTags } from "@/lib/seo";
import {
  gaMeasurementId,
  indexingAllowed,
  SITE,
  siteUrl,
  THEME,
} from "@/lib/site";
import { commerceMode } from "@/lib/stripe";
import "./globals.css";

const title = `${SITE.name} · ${SITE.title}`;

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: { default: title, template: `%s · ${SITE.name}` },
  description: SITE.description,
  applicationName: SITE.name,
  // Shared defaults only. A page that sets openGraph or twitter replaces the
  // whole object, and a canonical here would point every future page at the
  // homepage. Each route sets its own title, description, url and canonical.
  // Search engines stay out until ALLOW_INDEXING=true. Each page sets robots
  // itself through pageMetadata; this is the default for a page that forgets,
  // so a new route cannot be indexed by accident. See src/lib/site.ts.
  robots: indexingAllowed()
    ? { index: true, follow: true }
    : { index: false, follow: false },
  openGraph: {
    type: "website",
    siteName: SITE.name,
    // "en-NZ" in the config is "en_NZ" to a link preview.
    locale: SITE.locale.replace("-", "_"),
  },
  twitter: { card: "summary_large_image" },
  // Proof of ownership for Google Search Console and Bing Webmaster Tools,
  // when the owner verifies with a page tag rather than a DNS record.
  verification: ownershipTags(),
};

export const viewport: Viewport = {
  // The look is the shop's own: shop.config.json says light or dark, and
  // the colour a phone's browser bar takes.
  themeColor: THEME.themeColor,
  colorScheme: THEME.colorScheme,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const counting =
    Boolean(process.env.VERCEL) && process.env.SITE_ANALYTICS !== "off";
  const live = liveActivity();
  const google = gaMeasurementId();
  return (
    <html lang={SITE.locale}>
      <body>
        <CartProvider mode={commerceMode()}>{children}</CartProvider>
        {/* Cookie-free page counts (Vercel only; off with SITE_ANALYTICS=off),
            the live window (LIVE_ACTIVITY) and, with GA_MEASUREMENT_ID set,
            Google Analytics for visitors who say OK, behind one notice. */}
        {counting || live !== "off" || google ? (
          <SiteAnalytics
            count={counting}
            live={live === "off" ? false : live}
            google={google}
          />
        ) : null}
      </body>
    </html>
  );
}
