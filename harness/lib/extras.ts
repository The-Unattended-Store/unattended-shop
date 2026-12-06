import type { DoctorDeps } from "../tools/doctor";
import type { HealthOptions } from "../tools/health";
import type { Command } from "./args";
import type { Harness, Job } from "./job";

/**
 * What a fuller copy of the kit adds to the command line. harness/installed.ts
 * says whether this copy has any: the paid kit names harness/extras.ts there,
 * and the free core names nothing.
 */
export type Extras = {
  /** Commands of its own, by name. */
  commands: Record<string, Command>;
  /** How a runtime is named to a person, or null for one it has no adapter for. */
  runtimeName(runtime: string): string | null;
  /** The prompt an agent job is given on a runtime. */
  prompt(runtime: string, harness: Harness, job: Job): string;
  /** The mail connector as the configured runtime's adapter names it. */
  mail(harness: Harness): NonNullable<DoctorDeps["adapter"]>;
  /** The configured runtime's model for each size a job or a setup layer asks for. */
  models(harness: Harness): Record<string, string>;
  /** Extra connection checks from the packs that are switched on. */
  doctor(harness: Harness): NonNullable<DoctorDeps["extra"]>;
  /** Extra health checks from the packs that are switched on. */
  health(harness: Harness): NonNullable<HealthOptions["extra"]>;
};
