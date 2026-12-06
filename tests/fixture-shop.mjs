/**
 * The tests' own shop.
 *
 * A kit carries a small fixture shop in tests/fixtures/: a config, a list of
 * products, a supplier table and a log. When it is there, every test reads
 * that shop and not the one in this folder, so the tests that guard the
 * checkout and the harness say the same thing whatever the owner sells, in
 * whatever currency. The owner's own shop is checked separately, by the
 * tests in tests/shop/.
 *
 * The shop the kit is built from has no fixtures, so its tests read its own
 * files, as they always have.
 */
import { existsSync } from "node:fs";
import Module, { register } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { paidFirst, swapFor } from "./fixture-hooks.mjs";

const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));

// The tests in tests/shop/ are about the shop in this folder, so they read
// its own files. Each test file runs in a process of its own.
// So is the storefront contract in tests/contract/: it reads the pages this
// shop was last built into.
const ownShopTest = /\/tests\/(shop|contract)\//.test(
  (process.argv[1] ?? "").split(path.sep).join("/"),
);

if (!ownShopTest && existsSync(path.join(fixtures, "shop.config.json"))) {
  // Files loaded with `import`.
  register("./fixture-hooks.mjs", import.meta.url);
  // Files loaded with `require`, which is how the TypeScript loader loads
  // this project's own files.
  const resolveFilename = Module._resolveFilename;
  Module._resolveFilename = function (request, parent, ...rest) {
    const found = resolveFilename.call(this, request, parent, ...rest);
    const file = swapFor(found.split(path.sep).join("/"));
    return file ? path.join(fixtures, paidFirst(file)) : found;
  };
}
