"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ago, readFeed, sentence, type Feed } from "@/lib/activity-text";
import { readChoice } from "@/lib/visit-choice";

/** How often the window asks for news while it is on screen. */
const ASK_EVERY_MS = 15_000;

/**
 * The live window: what has just happened in the shop.
 *
 * It asks /api/activity every few seconds while the page is on screen, and
 * not at all while it is hidden. Until there is something to show it renders
 * `children` (the shop log on the home page), so the panel is never empty
 * and a shop with the window switched off looks exactly as it did.
 */
export default function LiveFeed({
  title,
  limit = 30,
  more = false,
  children,
}: {
  title: string;
  limit?: number;
  /** Link to the full window on /log. */
  more?: boolean;
  children?: ReactNode;
}) {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [now, setNow] = useState(0);
  // True when this browser said "Don't count me": its own visits never show.
  const [uncounted, setUncounted] = useState(false);

  useEffect(() => {
    let stopped = false;
    let asking = false;
    const ask = async () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      try {
        const response = await fetch("/api/activity", {
          headers: { Accept: "application/json" },
        });
        const read = response.ok ? readFeed(await response.json()) : null;
        if (!stopped && read) setFeed(read);
      } catch {
        // Keep what is already shown.
      } finally {
        asking = false;
        // Also moves "2m ago" on when nothing new has arrived.
        if (!stopped) {
          setNow(Date.now());
          setUncounted(readChoice() === "off");
        }
      }
    };
    void ask();
    const timer = window.setInterval(ask, ASK_EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, []);

  const events = feed?.events.slice(0, limit) ?? [];
  if (events.length === 0 && children) return <>{children}</>;
  return (
    <section className="log-panel live" aria-labelledby="live-title">
      <div className="row-head">
        <h2 id="live-title">
          <span className="live-dot" aria-hidden="true" />
          {title}
        </h2>
        {more ? (
          <Link href="/log">The whole window →</Link>
        ) : (
          feed &&
          feed.viewsLastHour > 0 && (
            <span>
              {feed.viewsLastHour} design{" "}
              {feed.viewsLastHour === 1 ? "page" : "pages"} opened in the last
              hour
            </span>
          )
        )}
      </div>
      <div className="log" role="group" aria-label="Recent shop activity">
        {events.length === 0 && (
          <p>
            <b>now</b>
            <span>
              {feed
                ? "Quiet right now. This fills as people come by."
                : "Looking through the window…"}
            </span>
          </p>
        )}
        {events.map((event) => {
          const line = sentence(event, now);
          return (
            <p key={`${event.at}${event.kind}${event.product?.href ?? ""}`}>
              <b>{ago(event.at, now)}</b>
              <span>
                {line.before}
                {event.product && (
                  <Link href={event.product.href}>{event.product.name}</Link>
                )}
                {line.after} <span className="by">{line.tag}</span>
              </span>
            </p>
          );
        })}
      </div>
      {uncounted && !more && (
        <p className="hint">
          This browser is set to &ldquo;Don&rsquo;t count me&rdquo;, so your own
          visits are not shown here. You can change that on the{" "}
          <Link href="/privacy">privacy page</Link>.
        </p>
      )}
    </section>
  );
}
