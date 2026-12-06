"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  dayLabel,
  litDots,
  money,
  RANGES,
  readTotals,
  SERIES,
  type Range,
  type SeriesKey,
  type Totals,
} from "@/lib/dashboard-text";
import { SITE } from "@/lib/site";
import LiveFeed from "./LiveFeed";

/** How often the numbers are asked for again while the page is on screen. */
const ASK_EVERY_MS = 60_000;
const CHART_ROWS = 12;
const BAR_DOTS = 24;

const still = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A number that counts up to its value. Stands still for reduced-motion visitors. */
function CountUp({
  value,
  format = (n: number) => n.toLocaleString(SITE.locale),
}: {
  value: number;
  format?: (n: number) => string;
}) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (still()) {
      from.current = value;
      return setShown(value);
    }
    const start = from.current;
    const began = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / 900);
      const eased = 1 - (1 - t) ** 3;
      const next = Math.round(start + (value - start) * eased);
      from.current = next;
      setShown(next);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <>
      <span aria-hidden="true">{format(shown)}</span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

function Tile({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="dash-tile">
      <span className="dash-label">{label}</span>
      <strong>{children}</strong>
      {note && <span className="dash-note">{note}</span>}
    </div>
  );
}

/** A row of dots, some lit: a bar drawn the way the shop sign is. */
function DotBar({ value, max }: { value: number; max: number }) {
  const lit = litDots(value, max, BAR_DOTS);
  return (
    <span className="dash-bar" aria-hidden="true">
      {Array.from({ length: BAR_DOTS }, (_, i) => (
        <i
          key={i}
          className={i < lit ? "dot-on" : "dot-dim"}
          style={i < lit ? { animationDelay: `${i * 22}ms` } : undefined}
        />
      ))}
    </span>
  );
}

/** One series, a column of dots for each day. Point at a day, or use the arrow keys, to read it. */
function DotChart({ totals, series }: { totals: Totals; series: SeriesKey }) {
  const days = totals.days;
  const [picked, setPicked] = useState<number | null>(null);
  const active = Math.min(picked ?? days.length - 1, days.length - 1);
  const max = Math.max(0, ...days.map((day) => day[series]));
  const about = SERIES.find((entry) => entry.key === series) ?? SERIES[0];
  const day = days[active];
  if (!day) return null;
  const value = day[series];
  const move = (event: React.KeyboardEvent) => {
    const step =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (!step) return;
    event.preventDefault();
    setPicked(Math.max(0, Math.min(days.length - 1, active + step)));
  };
  return (
    <div className="dash-chart">
      <div
        // A new key replays the dots lighting up when the series or range changes.
        key={`${series}${days.length}`}
        className="dash-dots"
        role="img"
        aria-label={`${about.label} for the last ${days.length} days. Highest day: ${max.toLocaleString(SITE.locale)}. Use the left and right arrow keys to read each day.`}
        tabIndex={0}
        onKeyDown={move}
        onPointerLeave={() => setPicked(null)}
      >
        {days.map((entry, column) => {
          const lit = litDots(entry[series], max, CHART_ROWS);
          return (
            <span
              key={entry.day}
              className={column === active ? "dash-col on" : "dash-col"}
              onPointerEnter={() => setPicked(column)}
              onPointerDown={() => setPicked(column)}
            >
              {Array.from({ length: CHART_ROWS }, (_, row) => (
                <i
                  key={row}
                  className={row < lit ? "dot-on" : "dot-dim"}
                  style={
                    row < lit
                      ? { animationDelay: `${column * 14 + row * 30}ms` }
                      : undefined
                  }
                />
              ))}
            </span>
          );
        })}
      </div>
      <p className="dash-readout" aria-live="polite">
        <b>{dayLabel(day.day)}</b>
        <span>
          {value.toLocaleString(SITE.locale)} {about.unit[value === 1 ? 0 : 1]}
          {series === "orders" &&
            value > 0 &&
            ` · ${money(day.revenue, totals.currency)}`}
        </span>
      </p>
    </div>
  );
}

const countryNames =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null;
const countryName = (code: string) => {
  try {
    return countryNames?.of(code) ?? code;
  } catch {
    return code;
  }
};

/**
 * The members' dashboard. Draws what the server gave it, then asks again
 * every minute while the page is on screen and whenever the range changes.
 */
export default function Dashboard({
  initial,
  selling,
}: {
  initial: Totals | null;
  /** Real payments are being taken. */
  selling: boolean;
}) {
  const router = useRouter();
  const [totals, setTotals] = useState<Totals | null>(initial);
  const [range, setRange] = useState<Range>(30);
  const [series, setSeries] = useState<SeriesKey>("pages");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stopped = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/api/dashboard?days=${range}`, {
          headers: { Accept: "application/json" },
        });
        // The cookie ran out: show the sign-up again.
        if (response.status === 401) return router.refresh();
        const read = response.ok ? readTotals(await response.json()) : null;
        if (stopped) return;
        if (read) setTotals(read);
        setFailed(!read);
      } catch {
        if (!stopped) setFailed(true);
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
  }, [range, router]);

  if (!totals)
    return (
      <p className="dash-empty" role="status">
        {failed
          ? "The numbers are not available just now. This page will try again in a minute."
          : "Reading the numbers…"}
      </p>
    );

  const sum = (key: SeriesKey) =>
    totals.days.reduce((total, day) => total + day[key], 0);
  const topViews = Math.max(0, ...totals.designs.map((d) => d.views));
  const topPages = Math.max(0, ...totals.countries.map((c) => c.pages));

  return (
    <div className="dash">
      <div className="dash-bar-row">
        <div className="dash-switch" role="group" aria-label="Period">
          {RANGES.map((days) => (
            <button
              key={days}
              type="button"
              aria-pressed={range === days}
              onClick={() => setRange(days)}
            >
              {days} days
            </button>
          ))}
        </div>
        <span className="dash-since">
          <span className="live-dot" aria-hidden="true" />
          {totals.since
            ? `Counting since ${dayLabel(totals.since)}`
            : "Counting starts with the first visit"}
        </span>
      </div>

      <section className="dash-tiles" aria-label="Totals for the period">
        <Tile label="Visits" note="pages opened">
          <CountUp value={sum("pages")} />
        </Tile>
        <Tile label="Design views">
          <CountUp value={sum("views")} />
        </Tile>
        <Tile label="Bag adds">
          <CountUp value={sum("bags")} />
        </Tile>
        <Tile
          label="Orders"
          note={
            selling
              ? `${totals.sales.units.toLocaleString(SITE.locale)} ${totals.sales.units === 1 ? "item" : "items"}`
              : "test payments only so far"
          }
        >
          <CountUp value={totals.sales.orders} />
        </Tile>
        <Tile
          label="Gross revenue"
          note={selling ? "before costs" : "counts from the first real order"}
        >
          <CountUp
            value={totals.sales.revenue}
            format={(cents) => money(cents, totals.currency)}
          />
        </Tile>
        <Tile label="Members" note="all time">
          <CountUp value={totals.members} />
        </Tile>
      </section>

      <section className="dash-panel" aria-labelledby="dash-days">
        <div className="row-head">
          <h2 id="dash-days">Day by day</h2>
          <div className="dash-switch" role="group" aria-label="What to chart">
            {SERIES.map((entry) => (
              <button
                key={entry.key}
                type="button"
                aria-pressed={series === entry.key}
                onClick={() => setSeries(entry.key)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        </div>
        <DotChart totals={totals} series={series} />
      </section>

      <div className="dash-two">
        <section className="dash-panel" aria-labelledby="dash-designs">
          <h2 id="dash-designs">Most-viewed designs</h2>
          {totals.designs.length === 0 ? (
            <p className="dash-empty">No design has been opened yet.</p>
          ) : (
            <ol className="dash-list">
              {totals.designs.map((design) => (
                <li key={design.href}>
                  <span className="dash-row">
                    <Link href={design.href}>{design.name}</Link>
                    <span>
                      {design.views.toLocaleString(SITE.locale)}{" "}
                      {design.views === 1 ? "view" : "views"}
                      {design.bags > 0 &&
                        ` · ${design.bags.toLocaleString(SITE.locale)} in bags`}
                    </span>
                  </span>
                  <DotBar value={design.views} max={topViews} />
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="dash-panel" aria-labelledby="dash-places">
          <h2 id="dash-places">Where visitors are</h2>
          {totals.countries.length === 0 ? (
            <p className="dash-empty">No visit with a known country yet.</p>
          ) : (
            <ol className="dash-list">
              {totals.countries.map((place) => (
                <li key={place.country}>
                  <span className="dash-row">
                    <span>{countryName(place.country)}</span>
                    <span>
                      {place.pages.toLocaleString(SITE.locale)}{" "}
                      {place.pages === 1 ? "page" : "pages"}
                    </span>
                  </span>
                  <DotBar value={place.pages} max={topPages} />
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="dash-two">
        <section className="dash-panel" aria-labelledby="dash-harness">
          <h2 id="dash-harness">What the harness did</h2>
          <dl className="dash-facts">
            <div>
              <dt>Hourly checks run</dt>
              <dd>
                <CountUp value={totals.harness.checks} />
              </dd>
            </div>
            <div>
              <dt>Orders sent to the printer</dt>
              <dd>
                <CountUp value={totals.harness.printed} />
              </dd>
            </div>
            <div>
              <dt>Orders shipped</dt>
              <dd>
                <CountUp value={totals.harness.shipped} />
              </dd>
            </div>
            <div>
              <dt>Staff on site</dt>
              <dd>0</dd>
            </div>
          </dl>
        </section>
        <LiveFeed title="Live · right now" limit={6} more />
      </div>

      {failed && (
        <p className="hint" role="status">
          The last refresh did not arrive; these are the numbers from before.
        </p>
      )}
    </div>
  );
}
