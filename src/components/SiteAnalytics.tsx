"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import {
  googleAllowed,
  markGoogleTag,
  openLiveWindow,
  readChoice,
  saveChoice,
  tellLive,
  type Choice,
} from "@/lib/visit-choice";

/**
 * Removes everything after the "?" from an address before it is counted.
 * Some addresses on this site carry things that must not leave it: the
 * checkout session on the thank-you page, the token on a kit download link.
 * No page here needs its query string to be told apart from another.
 */
export function withoutQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

/** What goes to the counter for one page view: nothing at all once the visitor has said no. */
export function countable(
  event: BeforeSendEvent,
  choice: string | null,
): BeforeSendEvent | null {
  return choice === "off" ? null : { ...event, url: withoutQuery(event.url) };
}

/** The design a page is about, when the address is a design's own page. */
export const designOn = (pathname: string | null) =>
  /^\/products\/([a-z0-9][a-z0-9-]*)$/.exec(pathname ?? "")?.[1] ?? null;

/** Tells the shop when a page is opened. Renders nothing. */
function LiveWindowPing() {
  const pathname = usePathname();
  useEffect(() => {
    openLiveWindow();
    const design = designOn(pathname);
    // A design's page shows in the window; any other page is only counted.
    if (design) tellLive("view", design);
    else tellLive("page");
  }, [pathname]);
  return null;
}

type Gtag = (...args: unknown[]) => void;

/**
 * The page and referring page as Google is told them: without anything after
 * a "?" or "#". Google otherwise reads the browser's own address into every
 * hit it sends, page view or not, so this is set before anything is sent.
 */
export function googleAddress(href: string, referrer: string) {
  return {
    page_location: withoutQuery(href),
    page_referrer: referrer ? withoutQuery(referrer) : "",
  };
}

/**
 * Google Analytics 4, for a visitor who said OK. Loaded only then, with
 * advertising features off. The address is set without its query string
 * before the tag is configured, so the first page view (which the tag sends
 * itself) and every later hit carry the cleaned address; later pages in the
 * same visit are sent by hand after the address is set again.
 */
function GoogleTag({ id }: { id: string }) {
  const pathname = usePathname();
  const first = useRef(true);
  useEffect(() => {
    markGoogleTag(id);
    const w = window as unknown as { dataLayer?: unknown[]; gtag?: Gtag };
    w.dataLayer = w.dataLayer ?? [];
    w.gtag =
      w.gtag ??
      function gtag() {
        // gtag.js reads the arguments object itself, not an array.
        // eslint-disable-next-line prefer-rest-params
        w.dataLayer!.push(arguments);
      };
    const address = googleAddress(window.location.href, document.referrer);
    w.gtag("set", address);
    w.gtag("js", new Date());
    w.gtag("config", id, {
      ...address,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
  }, [id]);
  useEffect(() => {
    // The first page is sent by the config above.
    if (first.current) {
      first.current = false;
      return;
    }
    const w = window as unknown as { gtag?: Gtag };
    const address = googleAddress(window.location.href, document.referrer);
    w.gtag?.("set", address);
    w.gtag?.("event", "page_view", { ...address, page_title: document.title });
  }, [pathname]);
  return (
    <Script
      src={`https://www.googletagmanager.com/gtag/js?id=${id}`}
      strategy="afterInteractive"
    />
  );
}

/**
 * Page counts by Vercel Web Analytics and the shop's own live window, with a
 * notice that says so.
 *
 * The counter records which pages are visited, from where, and on what kind
 * of device. The live window shows that someone, somewhere, opened a design's
 * page. Neither sets a cookie or follows a visitor from one day or one site
 * to the next, so the notice is a courtesy and a way out, not a legal gate:
 * it shows once, and "Don't count me" stops every later page view from this
 * browser being sent to either.
 *
 * `count` is on only on Vercel (see the root layout); the script comes from
 * this site's own address, so the content security policy is unchanged.
 * `live` says how much of a visitor's place the live window shows.
 */
export default function SiteAnalytics({
  count = true,
  live = false,
  google = null,
}: {
  count?: boolean;
  live?: false | "city" | "country";
  /** A GA4 measurement id, loaded only after the visitor says OK. */
  google?: string | null;
}) {
  // "unread" until the browser's saved answer has been read, so the notice
  // never flashes for someone who has already answered.
  const [choice, setChoice] = useState<string | null>("unread");
  useEffect(() => setChoice(readChoice()), []);
  const answer = (next: Choice) => {
    saveChoice(next);
    setChoice(next);
  };
  return (
    <>
      {count && (
        <Analytics beforeSend={(event) => countable(event, readChoice())} />
      )}
      {live && <LiveWindowPing />}
      {google && googleAllowed(choice) && <GoogleTag id={google} />}
      {choice === null && (
        <aside className="visit-notice" aria-label="How visits are counted">
          <p>
            This site counts page visits
            {live &&
              `, and its live window shows recent ones by ${live === "city" ? "town" : "country"}, never by person`}
            . Counting uses no cookies and no advertising trackers, and it
            cannot tell who you are.
            {google &&
              " If you press OK, we also use Google Analytics, which sets cookies, to learn how people find the shop."}{" "}
            <Link href="/privacy">Privacy</Link>
          </p>
          <p className="visit-notice-actions">
            <button type="button" onClick={() => answer("ok")}>
              OK
            </button>
            <button type="button" onClick={() => answer("off")}>
              Don&rsquo;t count me
            </button>
          </p>
        </aside>
      )}
    </>
  );
}
