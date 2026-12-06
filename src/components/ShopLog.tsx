import Link from "next/link";
import { getPublicJob } from "@/lib/jobs-public";
import { logDate, shopLog } from "@/lib/shop-log";

/**
 * The shop log as a terminal-style panel. Each line names what wrote it: a
 * harness job, linked to that job's description on the kit page, or "human"
 * for entries from before the harness existed.
 */
export default function ShopLog({
  limit,
  title = "Shop log",
  more = false,
}: {
  limit?: number;
  title?: string;
  more?: boolean;
}) {
  const entries = limit ? shopLog.slice(0, limit) : shopLog;
  return (
    <section className="log-panel" aria-labelledby="log-title">
      <div className="row-head">
        <h2 id="log-title">{title}</h2>
        {more && <Link href="/log">All {shopLog.length} entries →</Link>}
      </div>
      <div className="log" role="group" aria-label="Shop log entries">
        {entries.map((entry) => {
          const job = getPublicJob(entry.job);
          return (
            <p key={`${entry.at}${entry.text}`}>
              <b>{logDate(entry)}</b>
              <span>
                {entry.asked && <i>Asked the human </i>}
                {entry.text}{" "}
                {job ? (
                  <Link className="by" href={`/kit#job-${job.id}`}>
                    {job.id}
                  </Link>
                ) : (
                  <span className="by">{entry.job}</span>
                )}
              </span>
            </p>
          );
        })}
      </div>
    </section>
  );
}
