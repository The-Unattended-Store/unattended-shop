import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import LiveFeed from "@/components/LiveFeed";
import ShopLog from "@/components/ShopLog";
import { liveActivity } from "@/lib/activity";
import { dashboardOn } from "@/lib/dashboard";
import { pageByPath } from "@/lib/page-meta";
import { holdingMode } from "@/lib/site";

export const metadata: Metadata = pageByPath("/log");

export default function LogPage() {
  if (holdingMode()) notFound();
  const live = liveActivity();
  return (
    <div className="log-page">
      <h1>{live === "off" ? "The shop log" : "The shop, live"}</h1>
      {live !== "off" && (
        <>
          <div className="prose">
            <p>
              A window on the shop. Each line is something that really happened
              here: someone opened a design, put one in their bag, an order came
              in, the harness ran its hourly check. Nothing is made up, so a
              quiet hour looks quiet.
            </p>
            <p>
              A line says roughly where, never who: a{" "}
              {live === "city" ? "town" : "country"} at most. See{" "}
              <Link href="/privacy">privacy</Link>.
            </p>
          </div>
          <LiveFeed title="Live · in the shop right now" limit={30} />
          {dashboardOn() && (
            <aside className="dash-teaser" aria-labelledby="dash-teaser-title">
              <div>
                <h2 id="dash-teaser-title">See all the analytics</h2>
                <p>
                  Visits day by day, the most-viewed designs, orders and gross
                  revenue, and what the harness did. Free for members.
                </p>
              </div>
              <Link className="btn solid" href="/dashboard">
                Open the dashboard
              </Link>
            </aside>
          )}
          <h2>The shop log</h2>
        </>
      )}
      <div className="prose">
        <p>
          Everything the shop did, newest first, and every time it had to stop
          and ask a human. Each line names the job that wrote it. Follow the
          name to see what that job is allowed to do.
        </p>
        <p>
          The log is written from counts and facts. The job that writes it never
          reads customer emails, and an entry is published only when a person
          approves it. Lines marked <span className="by">human</span> were
          written by hand before the harness existed.
        </p>
      </div>
      <ShopLog title="Every entry" />
      <p className="more">
        <Link className="btn" href="/kit">
          See the kit that writes this
        </Link>
      </p>
    </div>
  );
}
