import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * The kit's own release state. While the licence is a draft, the kit must say
 * it is not for sale everywhere a buyer would look. Once the licence is
 * settled, nothing may still call it a draft. Nothing here decides what the
 * answers are.
 */
const root = process.cwd();
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const kit = JSON.parse(read("kit.json")) as {
  version: string;
  status?: string;
};

/** Text left for the seller or a lawyer to settle, e.g. "[ADDRESS TO CONFIRM]". */
export const PLACEHOLDER =
  /\[[^\]\n]*(TO CONFIRM|FOR LEGAL REVIEW)[^\]\n]*\]|\[\d+\]/;

/** True once the licence has no draft notice and nothing left to settle. */
export const licenceSettled = (licence: string) =>
  !/\*\*DRAFT\b/.test(licence) && !PLACEHOLDER.test(licence);

// An owner may replace the README with their shop's own. Then it says nothing about the kit.
const kitReadme = () => {
  const readme = read("README.md");
  return readme.startsWith("# The Unattended Kit") ? readme : null;
};

test("the kit's version is the same in kit.json, the README and the changelog", () => {
  assert.match(kit.version, /^\d+\.\d+\.\d+$/);
  const changelog = /^## (\S+)/m.exec(read("CHANGELOG.md"));
  assert.equal(
    changelog?.[1],
    kit.version,
    "CHANGELOG.md starts at another version",
  );
  const readme = kitReadme();
  if (!readme) return;
  const named = /^\*\*Version (\S+?)\.(?:\*\*| )/m.exec(readme);
  assert.equal(named?.[1], kit.version, "README.md names another version");
  if (kit.version.startsWith("0."))
    assert.match(readme, /early access/i, "a 0.x version is early access");
});

test("a draft licence means not for sale, said plainly; a settled one leaves no draft behind", () => {
  const licence = existsSync(path.join(root, "LICENCE.md"))
    ? read("LICENCE.md")
    : null;
  // The free core carries its own licence, and the README beside it still
  // speaks of the paid kit, whose licence this copy cannot see.
  const free = licence !== null && /^MIT License/.test(licence);
  const readme = free ? null : kitReadme();
  const latest = read("CHANGELOG.md").split(/^## /m)[1] ?? "";
  if (licence === null || !licenceSettled(licence)) {
    if (licence !== null)
      assert.match(
        licence,
        /\*\*DRAFT\. Not in force\.\*\*/,
        "a licence with anything left to settle must carry its draft notice",
      );
    assert.match(
      kit.status ?? "",
      /not for sale/i,
      "kit.json must say the kit is not for sale",
    );
    if (readme) {
      assert.match(readme, /not for sale yet/i);
      assert.match(readme, /licence[^\n]*? is a draft/i);
    }
    return;
  }
  assert.doesNotMatch(kit.status ?? "", /draft|not for sale/i);
  if (readme) assert.doesNotMatch(readme, /not for sale|is a draft/i);
  assert.doesNotMatch(
    latest,
    /^\S+ \(unreleased\)/,
    "the changelog needs its release date",
  );
  assert.match(
    read("docs/SETUP.md"),
    /## Questions\s+[^\n]*@/,
    "docs/SETUP.md needs a support address",
  );
});
