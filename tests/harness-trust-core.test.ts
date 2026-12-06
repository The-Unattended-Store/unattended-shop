import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { within } from "../harness/lib/proposal";
import { testHarness } from "./helpers";

/*
 * The line between code an agent job can change and code that runs with the
 * keys and the network, for whatever this copy of the kit holds. The same two
 * checks, and the ones about the adapters, are in tests/harness-trust.test.ts,
 * which the paid kit runs as well. Do not loosen one to get a change through:
 * ask the owner.
 */
const harness = testHarness();
const agents = harness.jobs.filter((candidate) => candidate.kind === "agent");

/** Every file `entry` loads when it starts: its imports, and theirs. Type-only imports load nothing. */
function loadedAtStart(entry: string): string[] {
  const seen = new Set<string>();
  const resolve = (from: string, spec: string) => {
    const base = path.join(path.dirname(from), spec);
    return [
      base,
      `${base}.ts`,
      `${base}.tsx`,
      path.join(base, "index.ts"),
    ].find(
      (file) => existsSync(file) && !/\/$/.test(file) && path.extname(file),
    );
  };
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) return;
    const text = readFileSync(file, "utf8");
    const specs = [
      ...text.matchAll(
        /^(?:import|export)\s+(?!type\s)(?:[^;'"]*?\sfrom\s+)?["'](\.[^"']+)["']/gm,
      ),
    ].map((match) => match[1]);
    for (const spec of specs) {
      const target = resolve(file, spec);
      assert.ok(target, `${file} imports ${spec}, which was not found`);
      visit(target);
    }
  };
  visit(entry);
  return [...seen].map((file) => file.split(path.sep).join("/"));
}

test("the harness command line loads none of the shop's code when it starts", () => {
  const loaded = loadedAtStart("harness/cli.ts");
  // It found the real graph, not an empty one.
  for (const expected of [
    "harness/commands.ts",
    "harness/lib/job.ts",
    "harness/tools/journal.ts",
    "harness/installed.ts",
  ])
    assert.ok(loaded.includes(expected), expected);
  // Everything a job can run with the keys starts from files under harness/.
  for (const file of loaded) assert.match(file, /^harness\//, file);
  // And no agent job may write any of them.
  for (const candidate of agents)
    for (const target of candidate.may.find(
      (p) => p.capability === "repo.write",
    )?.values ?? [])
      for (const file of loaded)
        assert.ok(
          !within(file, target),
          `${candidate.id} may write ${target}, which the command line loads (${file})`,
        );
});

test("the shop config is data the harness reads, and no agent job may write it", () => {
  // It is read as JSON, never imported, so nothing in it can run with the keys.
  const loader = readFileSync("harness/lib/job.ts", "utf8");
  assert.doesNotMatch(loader, /from\s+["'][^"']*shop\.config/);
  assert.match(loader, /JSON\.parse/);
  for (const candidate of agents)
    for (const target of candidate.may.find(
      (p) => p.capability === "repo.write",
    )?.values ?? [])
      assert.ok(
        !within("shop.config.json", target) &&
          !within("harness/harness.config.json", target),
        `${candidate.id} may write ${target}, which holds the shop config`,
      );
  // How the jobs are run stays out of the file the site builds into its pages.
  const shop = JSON.parse(readFileSync("shop.config.json", "utf8"));
  for (const key of ["harness", "repository", "runtime", "packs", "journalDir"])
    assert.ok(!(key in shop), `shop.config.json holds ${key}`);
});
