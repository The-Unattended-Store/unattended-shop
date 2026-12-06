/**
 * The harness jobs as the public site describes them. The log links each
 * line to the job that produced it (/kit#job-<id>), so the ids shown must
 * match the job files in harness/. A test checks that they do.
 *
 * The site shows only the jobs this copy of the kit holds: jobs-installed.ts
 * lists them, and is the kit's file.
 */
import { INSTALLED_JOBS } from "./jobs-installed";

export type PublicJob = {
  id: string;
  name: string;
  /** Whether an agent is involved at all. */
  kind: "Code, no agent" | "Script, no agent" | "Agent";
  when: string;
  does: string;
  /** Where it stops and waits for a person. */
  stops: string;
  pack: "Core" | "Digital products pack" | "Print-on-demand pack";
};

/** Every job the kit describes, whether or not this copy holds it. */
export const DESCRIBED_JOBS: readonly PublicJob[] = [
  {
    id: "purchase-delivery",
    name: "Purchase delivery",
    kind: "Code, no agent",
    when: "The moment a payment is confirmed",
    does: "Checks the payment with Stripe and hands the buyer a licence link. The same link works for updates. No database.",
    stops:
      "Nothing per order. A refund closes the download; a person makes the refund.",
    pack: "Digital products pack",
  },
  {
    id: "order-handoff",
    name: "Tee order hand-off",
    kind: "Code, no agent",
    when: "The moment a tee is paid for, plus an hourly sweep",
    does: "Sends the order to the printer as a draft, with the customer's address going from Stripe to the printer by code. One payment can never become two orders.",
    stops:
      "A draft costs nothing. A person confirms it, which is the moment money is spent.",
    pack: "Print-on-demand pack",
  },
  {
    id: "health-check",
    name: "Health check",
    kind: "Script, no agent",
    when: "Every hour",
    does: "Checks the site, checkout, payment webhook and download, and that every paid order reached the printer.",
    stops: "It never fixes anything. A failure is reported to the owner.",
    pack: "Core",
  },
  {
    id: "support-triage",
    name: "Support triage",
    kind: "Agent",
    when: "Twice a day",
    does: "Sorts every email to the shop and leaves a drafted reply in the mailbox.",
    stops:
      "It cannot send. A person reads the draft and presses send. Refunds are a recommendation only.",
    pack: "Core",
  },
  {
    id: "shop-log",
    name: "Daily shop log",
    kind: "Agent",
    when: "Every morning",
    does: "Writes the public log from counts and facts. It never reads what customers wrote.",
    stops: "It proposes the entries. They are published when a person merges.",
    pack: "Core",
  },
  {
    id: "weekly-numbers",
    name: "Weekly numbers",
    kind: "Agent",
    when: "Monday morning",
    does: "A script fetches every figure. The agent writes the sentences around them and changes none.",
    stops: "The report is private. Acting on it is a separate decision.",
    pack: "Core",
  },
  {
    id: "propose-changes",
    name: "Proposed changes",
    kind: "Agent",
    when: "Weekly, or when asked",
    does: "Makes one small, tested change to the copy or catalogue and explains why.",
    stops:
      "Every change waits to be merged. It cannot touch checkout, payments or its own rules.",
    pack: "Core",
  },
];

/** The jobs this copy of the kit holds, as the site shows them. */
export const PUBLIC_JOBS: readonly PublicJob[] = DESCRIBED_JOBS.filter((job) =>
  INSTALLED_JOBS.includes(job.id),
);

export const getPublicJob = (id: string) =>
  PUBLIC_JOBS.find((job) => job.id === id);
