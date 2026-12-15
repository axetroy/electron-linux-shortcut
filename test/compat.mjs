// Runtime compatibility smoke test for the minimum supported Node.js version.
// It intentionally avoids node:test/mock APIs, which are only available in
// newer Node.js releases used by the development toolchain.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createShortcut, listShortcuts, removeShortcut } from "../dist/index.js";

const home = fs.mkdtempSync(path.join(os.tmpdir(), "els-compat-"));
process.env.HOME = home;

try {
  const created = await createShortcut({ name: "Compat", command: "/bin/true" });
  if (!created.ok || created.files.length !== 1) {
    throw new Error(`createShortcut failed: ${created.errors.join("; ")}`);
  }

  const listed = await listShortcuts();
  if (listed.length !== 1) {
    throw new Error(`listShortcuts failed: expected 1 file, got ${listed.length}`);
  }

  const removed = await removeShortcut({ name: "Compat" });
  if (!removed.ok || removed.files.length !== 1) {
    throw new Error(`removeShortcut failed: ${removed.errors.join("; ")}`);
  }

  console.log("Runtime compatibility check passed");
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
