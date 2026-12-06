import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { coreProducts } from "@/lib/core-catalog";
import { setupPageAllowed } from "@/lib/setup-page";
import { SITE } from "@/lib/site";
import SetupRefresh from "./SetupRefresh";
import styles from "./setup.module.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Setup",
  robots: { index: false, follow: false },
};

/** What `npm run setup -- --json` prints. Only the parts this page shows. */
type Status = {
  done: number;
  total: number;
  errors: string[];
  allowed: string[];
  coreChanged: string[];
  layers: {
    id: string;
    order: number;
    title: string;
    who: "agent" | "owner" | "script";
    optional: boolean;
    state: string;
    next: boolean;
    blockedBy: string[];
    look: string[];
    checks: { check: string; pass: boolean; detail: string }[];
  }[];
};

/**
 * Asks the setup script, the same one the terminal uses. The page imports
 * none of the harness, so none of it is ever built into the site.
 */
async function askScript(): Promise<Status | null> {
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["--import", "tsx", "harness/cli.ts", "setup", "--json"],
      { timeout: 20_000, maxBuffer: 2_000_000 },
    );
    return JSON.parse(stdout) as Status;
  } catch (error) {
    // The script exits with an error when a guide or the core has a problem,
    // and still prints the status first.
    const printed = (error as { stdout?: unknown }).stdout;
    try {
      return typeof printed === "string"
        ? (JSON.parse(printed) as Status)
        : null;
    } catch {
      return null;
    }
  }
}

/**
 * One reading serves every open tab for a few seconds, so the script runs at
 * most once in that time however many pages are watching.
 */
const FRESH_MS = 8_000;
let last: { at: number; reading: Promise<Status | null> } | null = null;
function readStatus(): Promise<Status | null> {
  if (!last || Date.now() - last.at > FRESH_MS)
    last = { at: Date.now(), reading: askScript() };
  return last.reading;
}

const WHO = {
  agent: "built by your agent",
  owner: "yours to do",
  script: "checked by a script",
} as const;

/**
 * Where setup stands, on the owner's own machine only. It shows and changes
 * nothing: the same status `npm run setup` prints, read again every few
 * seconds. A setting is shown as set or not set, never its value.
 */
export default async function SetupPage() {
  const request = await headers();
  if (
    !setupPageAllowed(
      process.env.NODE_ENV,
      request.get("host"),
      request.get("x-forwarded-for"),
    )
  )
    notFound();

  const status = await readStatus();
  if (!status)
    return (
      <main className={styles.page}>
        <SetupRefresh />
        <h1>Setting up {SITE.name}</h1>
        <p className={styles.problem} role="alert">
          The setup status could not be read. Run <code>npm run setup</code> in
          a terminal to see why.
        </p>
      </main>
    );
  const changed = status.coreChanged;
  // A real product's page, for the guides that say "look at a product".
  const firstProduct = coreProducts[0]?.listing?.slug ?? "";
  const percent = status.total
    ? Math.round((status.done / status.total) * 100)
    : 0;
  const next = status.layers.find((layer) => layer.next);

  return (
    <main className={styles.page}>
      <SetupRefresh seconds={10} />
      <h1>Setting up {SITE.name}</h1>
      <p className={styles.lede}>
        This page is on your machine only. It reads what is really there and
        changes nothing. It is not part of the site your customers see.
      </p>

      <div
        className={styles.bar}
        role="progressbar"
        aria-label="Layers done"
        aria-valuemin={0}
        aria-valuemax={status.total}
        aria-valuenow={status.done}
      >
        <div className={styles.fill} style={{ width: `${percent}%` }} />
      </div>
      <p className={styles.count}>
        {status.done} of {status.total} layers done
        {next ? `. Next: ${next.title}.` : "."}
      </p>

      {(status.errors.length > 0 || changed.length > 0) && (
        <div className={styles.problem} role="alert">
          {changed.length > 0 && (
            <p>
              {changed.length} core file{changed.length === 1 ? "" : "s"} differ
              from the kit: {changed.slice(0, 5).join(", ")}. Setup does not
              change the core. Put them back before going on.
            </p>
          )}
          {status.errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}

      <ol className={styles.layers}>
        {status.layers.map((layer) => (
          <li
            key={layer.id}
            className={[
              styles.layer,
              layer.state === "done" ? styles.done : "",
              layer.next ? styles.next : "",
            ].join(" ")}
          >
            <span className={styles.no}>{layer.order}</span>
            <span className={styles.title}>
              {layer.title}
              {layer.optional ? " (optional)" : ""}
            </span>
            <span className={styles.state}>
              {layer.state}
              {layer.next ? " · next" : ""}
            </span>
            {layer.state !== "done" && (
              <ul className={styles.detail}>
                <li>{WHO[layer.who]}</li>
                {layer.state === "blocked" ? (
                  <li>waits for {layer.blockedBy.join(", ")}</li>
                ) : (
                  layer.checks
                    .filter((check) => !check.pass)
                    .map((check) => <li key={check.check}>{check.detail}</li>)
                )}
                {layer.look.length > 0 && (
                  <li>
                    look before you sign off:{" "}
                    {layer.look.map((address, index) => {
                      const href = address.replace("{product}", firstProduct);
                      return (
                        <span key={address}>
                          {index > 0 ? ", " : ""}
                          <a href={href} target="_blank" rel="noreferrer">
                            {href}
                          </a>
                        </span>
                      );
                    })}
                  </li>
                )}
              </ul>
            )}
          </li>
        ))}
      </ol>

      <p className={styles.foot}>
        {status.allowed.length > 0
          ? `You have allowed setup to do for you: ${status.allowed.join(", ")}.`
          : "Nothing is set up in your accounts for you unless you allow it."}{" "}
        The same list in a terminal: <code>npm run setup</code>. To test each
        connection: <code>npm run harness -- doctor</code>.
      </p>
    </main>
  );
}
