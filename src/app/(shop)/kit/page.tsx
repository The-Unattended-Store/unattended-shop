import type { Metadata } from "next";
import { notFound } from "next/navigation";
import BuyKit from "@/components/BuyKit";
import ShopLog from "@/components/ShopLog";
import SignupForm from "@/components/SignupForm";
import { formatMoney } from "@/lib/catalog";
import { PUBLIC_JOBS } from "@/lib/jobs-public";
import { KIT, kitSales } from "@/lib/kit";
import { pageByPath } from "@/lib/page-meta";
import { holdingMode } from "@/lib/site";
import { commerceMode } from "@/lib/stripe";

export function generateMetadata(): Metadata {
  return pageByPath("/kit");
}
// KIT_SALES and the checkout mode are deployment settings, not per-visitor
// data, so the page is cached and regenerated at most hourly.
export const revalidate = 3600;

const RULES = [
  "Scripts fetch and count. Agents read and write words. No agent works out a number.",
  "Approval means a person makes the last click. Jobs leave merge requests and drafts; they cannot finish the action.",
  "Limits are in the keys, not only the prompts: a read-only payments key, a repository token that cannot publish.",
  "The job that writes in public never reads what strangers wrote.",
];

/**
 * The page for the shop's one digital product, and the list of jobs that run
 * the shop (the shop log links each line to its job here). This is a sample:
 * rewrite the top half for whatever you sell.
 */
export default function DigitalProductPage() {
  if (holdingMode()) notFound();
  const open = kitSales() === "open";
  const demo = commerceMode() === "demo";
  return (
    <div className="kit">
      <header className="kit-head">
        <h1>{KIT.name}</h1>
        <p className="lede">
          A sample digital product. It is sold on its own, with no bag and no
          shipping, and delivered as a licence link the moment it is paid for.
        </p>
      </header>

      <section className="kit-buy" aria-labelledby="buy-title">
        <h2 id="buy-title">{open ? "Buy it" : "Not released yet"}</h2>
        {open ? (
          <>
            <p className="price big">{formatMoney(KIT.price)}</p>
            <p>
              One payment. {KIT.updatesMonths} months of updates. Delivered as a
              licence link the moment you pay.
            </p>
            <BuyKit demo={demo} label="Buy the download" />
          </>
        ) : (
          <>
            <p>
              Not on sale yet. Leave an address and you get one email when it is
              ready.
            </p>
            <SignupForm list="kit" label="Tell me when it is ready" />
          </>
        )}
      </section>

      <section aria-labelledby="jobs-title">
        <h2 id="jobs-title">The jobs that run this shop</h2>
        <ul className="jobs">
          {PUBLIC_JOBS.map((job) => (
            <li key={job.id} id={`job-${job.id}`}>
              <div className="job-head">
                <b>{job.name}</b>
                <span>
                  {job.kind} · {job.pack}
                </span>
              </div>
              <p className="job-when">{job.when}</p>
              <p>{job.does}</p>
              <p className="job-stops">
                <i>Stops and asks: </i>
                {job.stops}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="safe-title">
        <h2 id="safe-title">How it stays safe</h2>
        <ul className="ticks">
          {RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </section>

      <ShopLog limit={5} title="The shop log" more />
    </div>
  );
}
