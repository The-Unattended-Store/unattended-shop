import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import Dashboard from "@/components/Dashboard";
import DotText from "@/components/DotText";
import MemberGate from "@/components/MemberGate";
import {
  dashboardOn,
  dashboardTotals,
  isMember,
  MEMBER_COOKIE,
} from "@/lib/dashboard";
import { getMemberLinkConfig } from "@/lib/email";
import { getStripeConfig } from "@/lib/stripe";
import { pageMetadata } from "@/lib/seo";
import { holdingMode, SITE } from "@/lib/site";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata({
  title: "Dashboard",
  description: `The ${SITE.name} shop's numbers: visits, design views, orders and what the harness did.`,
  path: "/dashboard",
  robots: { index: false, follow: false },
});

/** Real money is being taken, so sales can be more than zero. */
function selling(): boolean {
  try {
    return getStripeConfig().live;
  } catch {
    return false;
  }
}

const LOCKED = [
  "Visits, day by day",
  "Most-viewed designs",
  "Orders and gross revenue",
  "Where visitors are",
  "What the harness did",
];

const LINK_NOTES: Record<string, string> = {
  expired:
    "That link has run out or was already replaced. Enter your email for a new one.",
  wait: "That did not go through just now. Wait a minute and try the link again, or ask for a new one.",
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (holdingMode() || !dashboardOn()) notFound();
  const { link } = await searchParams;
  const member = isMember((await cookies()).get(MEMBER_COOKIE)?.value);
  const totals = member ? await dashboardTotals(30) : null;
  return (
    <div className="dash-page">
      <header className="dash-head">
        <h1>
          <DotText text="DASHBOARD" label="Dashboard" scale={1} />
        </h1>
        <p>
          The shop&rsquo;s own numbers, counted by the harness that runs it.
          Real figures only: a quiet day looks quiet.
        </p>
      </header>
      {member ? (
        <Dashboard initial={totals} selling={selling()} />
      ) : (
        <div className="dash-locked">
          <ul className="dash-locked-list" aria-label="What is inside">
            {LOCKED.map((title) => (
              <li key={title}>
                <span aria-hidden="true">▒▒</span> {title}
              </li>
            ))}
          </ul>
          <MemberGate
            confirm={Boolean(getMemberLinkConfig())}
            note={typeof link === "string" ? LINK_NOTES[link] : undefined}
          />
        </div>
      )}
      <p className="hint">
        Not all performance information is included. Totals only: no customer,
        no margin, nothing that says who anyone is. See{" "}
        <Link href="/privacy">privacy</Link>.
      </p>
    </div>
  );
}
