import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { EXTRAS } from "../harness/installed";
import { commands } from "../harness/commands";
import { isCore, loadCore } from "../harness/tools/setup";
import { PROVIDERS } from "../src/lib/fulfilment";
import {
  KIT_PROVIDERS,
  ORDER_READER,
  TABLE_PROVIDER,
} from "../src/lib/fulfilment/kit-suppliers";
import { INSTALLED_JOBS } from "../src/lib/jobs-installed";
import { DESCRIBED_JOBS, PUBLIC_JOBS } from "../src/lib/jobs-public";

/**
 * The three files that say what this copy of the kit holds. The free core
 * and the paid kit each have their own form of them, and nothing else in the
 * kit differs. Each must be the kit's (core), so an upgrade may replace it,
 * and each must agree with the files that are really here.
 */
const SEAMS = [
  "harness/installed.ts",
  "src/lib/fulfilment/kit-suppliers.ts",
  "src/lib/jobs-installed.ts",
];
const core = loadCore(".");

test("the files that differ between the editions are the kit's, never the owner's", () => {
  for (const file of SEAMS) {
    assert.ok(existsSync(file), file);
    assert.ok(isCore(file, core), `${file} is not core`);
  }
  // What the owner adds to stays theirs.
  assert.ok(!isCore("src/lib/fulfilment/registry.ts", core));
  assert.ok(!isCore("shop.config.json", core));
  assert.ok(!isCore("harness/harness.config.json", core));
});

test("the kit's list of suppliers names exactly the suppliers this copy holds", () => {
  const dir = "src/lib/fulfilment/providers";
  const held = readdirSync(dir)
    .map((name) => name.replace(/\.ts$/, ""))
    .filter(
      (name) => !name.startsWith("_") && isCore(`${dir}/${name}.ts`, core),
    )
    .sort();
  assert.deepEqual(Object.keys(KIT_PROVIDERS).sort(), held);
  // Packing your own stock is in every copy, and the shop's registry starts from the kit's list.
  assert.ok("manual" in KIT_PROVIDERS);
  for (const name of Object.keys(KIT_PROVIDERS))
    assert.ok(name in PROVIDERS, name);
  // A product table and a printer's order list belong to a supplier that is here.
  if (TABLE_PROVIDER) assert.ok(TABLE_PROVIDER.name in KIT_PROVIDERS);
  assert.equal(
    ORDER_READER !== null,
    existsSync("harness/lib/printful-orders.ts"),
  );
});

test("the kit's list of jobs names exactly the job files this copy holds", () => {
  const jobsIn = (dir: string) =>
    existsSync(dir)
      ? readdirSync(dir)
          .filter((name) => name.endsWith(".job.md"))
          .map((name) => name.replace(/\.job\.md$/, ""))
      : [];
  const packs = existsSync("harness/packs") ? readdirSync("harness/packs") : [];
  const held = [
    ...jobsIn("harness/jobs"),
    ...packs.flatMap((pack) =>
      jobsIn(path.join("harness/packs", pack, "jobs")),
    ),
  ].sort();
  assert.deepEqual([...INSTALLED_JOBS].sort(), held);
  // Each is described for the site, and the site shows those and no other.
  for (const id of INSTALLED_JOBS)
    assert.ok(
      DESCRIBED_JOBS.some((job) => job.id === id),
      id,
    );
  assert.deepEqual(PUBLIC_JOBS.map((job) => job.id).sort(), held);
});

test("the command line has the adapters' commands only where the adapters are", () => {
  const adapters = existsSync("harness/adapters");
  assert.equal(EXTRAS !== null, adapters);
  for (const name of ["export", "propose", "push-proposal"])
    assert.equal(name in commands, adapters, name);
  // What every copy has.
  for (const name of ["setup", "validate", "doctor", "health", "list", "show"])
    assert.ok(name in commands, name);
});
