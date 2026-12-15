import { test, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Module from "node:module";
import childProcess from "node:child_process";

import { createShortcut, removeShortcut, listShortcuts } from "../dist/index.js";
import { sanitizeName, formatExecArg, buildExec } from "../dist/desktop-entry.js";
import { getAppPath } from "../dist/electron.js";
import { isOwnedFile } from "../dist/registry.js";
import { resolveCommand } from "../dist/paths.js";

const OWNED_CONTENT =
  "[Desktop Entry]\nType=Application\nName=Existing\nExec=/bin/true\nX-Electron-Shortcut=1\n";
const FOREIGN_CONTENT =
  "[Desktop Entry]\nType=Application\nName=Foreign\nExec=/bin/true\n";

let tmpDir;
let originalHome;
let originalResourcesPath;
let customDesktopDir;
let xdgShouldFail;
let whichMap;
let databaseRefreshFails;
let databaseRefreshCalls;

function desktopDir() {
  return path.join(process.env.HOME, "Desktop");
}

function applicationsDir() {
  return path.join(process.env.HOME, ".local", "share", "applications");
}

function writeDesktopFile(filePath, content, mode) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  if (mode !== undefined) {
    fs.chmodSync(filePath, mode);
  }
}

function readContent(filePath) {
  return fs.readFileSync(filePath, "utf8");
}

function setFakeApp(app) {
  const originalLoad = Module._load;
  mock.method(Module, "_load", function (request, parent, isMain) {
    if (request === "electron") {
      return { app };
    }
    return originalLoad.call(this, request, parent, isMain);
  });
}

test.beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "electron-linux-shortcut-"));
  originalHome = process.env.HOME;
  originalResourcesPath = process.resourcesPath;
  process.env.HOME = tmpDir;

  customDesktopDir = null;
  xdgShouldFail = false;
  whichMap = new Map([["xdg-open", "/usr/bin/xdg-open"]]);
  databaseRefreshFails = true;
  databaseRefreshCalls = [];

  mock.method(childProcess, "execFile", (command, args, callback) => {
    if (command === "xdg-user-dir") {
      if (xdgShouldFail) {
        callback(new Error("xdg-user-dir not available"), "", "");
      } else {
        callback(null, `${customDesktopDir || ""}\n`, "");
      }
      return;
    }
    if (command === "which") {
      const resolved = whichMap.get(args && args[0]);
      if (resolved) {
        callback(null, `${resolved}\n`, "");
      } else {
        callback(new Error("not found"), "", "");
      }
      return;
    }
    if (command === "update-desktop-database") {
      databaseRefreshCalls.push(args && args[0]);
      if (databaseRefreshFails) {
        callback(new Error("update-desktop-database not available"), "", "");
      } else {
        callback(null, "", "");
      }
      return;
    }
    callback(new Error(`unexpected command: ${command}`), "", "");
  });
});

test.afterEach(() => {
  mock.restoreAll();

  if (originalHome === undefined) {
    delete process.env.HOME;
  } else {
    process.env.HOME = originalHome;
  }

  if (originalResourcesPath === undefined) {
    delete process.resourcesPath;
  } else {
    process.resourcesPath = originalResourcesPath;
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("createShortcut with no options uses electron app defaults", async () => {
  setFakeApp({
    getName: () => "Test App",
    getPath: (name) => (name === "exe" ? "/opt/Test App/Test App" : ""),
    getAppPath: () => tmpDir,
  });

  const result = await createShortcut();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.errors.length, 0);

  const expected = path.join(desktopDir(), "Test App.desktop");
  assert.deepEqual(result.files, [expected]);

  const content = readContent(expected);
  assert.match(content, /^\[Desktop Entry\]\n/);
  assert.match(content, /^Name=Test App\n/m);
  assert.match(content, /^Exec="\/opt\/Test App\/Test App"\n/m);
  assert.match(content, /^StartupWMClass=Test App\n/m);
  assert.match(content, /^X-Electron-Shortcut=1\n$/m);
  assert.equal(fs.statSync(expected).mode & 0o777, 0o755);
});

test("createShortcut with explicit command and args writes the expected Exec", async () => {
  const result = await createShortcut({
    name: "Open Temp",
    command: "/usr/bin/xdg-open",
    args: ["/tmp"],
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  const content = readContent(path.join(desktopDir(), "Open Temp.desktop"));
  assert.match(content, /^Exec=\/usr\/bin\/xdg-open \/tmp\n/m);
  assert.doesNotMatch(content, /StartupWMClass=/);
});

test("createShortcut escapes spaces, quotes and special characters", async () => {
  const args = [
    "hello world",
    'say "hi"',
    "cost $5",
    "back\\slash",
    "`tick`",
    "semi;colon",
    "line\nbreak",
  ];
  const result = await createShortcut({
    name: "Escaping",
    command: "/usr/bin/app",
    args,
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  const content = readContent(path.join(desktopDir(), "Escaping.desktop"));
  const execLine = content.split("\n").find((line) => line.startsWith("Exec="));
  const expected =
    "Exec=/usr/bin/app" +
    ' "hello world"' +
    ' "say \\"hi\\""' +
    ' "cost \\$5"' +
    ' "back\\\\slash"' +
    ' "\\`tick\\`"' +
    ' "semi;colon"' +
    " linebreak";
  assert.equal(execLine, expected);
  assert.ok(!content.includes("\r"));
});

test("bare commands are resolved with which; missing commands fail", async () => {
  whichMap.set("my-command", "/usr/local/bin/my-command");

  const okResult = await createShortcut({
    name: "Bare",
    command: "my-command",
    args: ["/tmp"],
  });
  assert.equal(okResult.ok, true, JSON.stringify(okResult));
  assert.match(
    readContent(path.join(desktopDir(), "Bare.desktop")),
    /^Exec=\/usr\/local\/bin\/my-command \/tmp\n/m
  );

  const badResult = await createShortcut({
    name: "Missing Command",
    command: "definitely-not-a-command",
  });
  assert.equal(badResult.ok, false);
  assert.ok(
    badResult.errors.some((error) =>
      error.includes("command not found: definitely-not-a-command")
    ),
    JSON.stringify(badResult.errors)
  );
});

test("overwrite false refuses to replace an existing file", async () => {
  const file = path.join(desktopDir(), "Existing.desktop");
  writeDesktopFile(file, OWNED_CONTENT);

  const result = await createShortcut({
    name: "Existing",
    command: "/bin/true",
    overwrite: false,
  });

  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some((error) => error === `file exists: ${file}`),
    JSON.stringify(result.errors)
  );
  assert.equal(readContent(file), OWNED_CONTENT);
  assert.deepEqual(result.files, []);
});

test("overwrite true still refuses a file without the ownership marker", async () => {
  const file = path.join(desktopDir(), "Foreign.desktop");
  writeDesktopFile(file, FOREIGN_CONTENT);

  const result = await createShortcut({
    name: "Foreign",
    command: "/bin/true",
    overwrite: true,
  });

  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some(
      (error) => error === `refusing to overwrite non-owned file: ${file}`
    ),
    JSON.stringify(result.errors)
  );
  assert.equal(readContent(file), FOREIGN_CONTENT);
});

test("overwrite true replaces an owned file", async () => {
  const file = path.join(desktopDir(), "Owned.desktop");
  writeDesktopFile(file, OWNED_CONTENT);

  const result = await createShortcut({
    name: "Owned",
    command: "/bin/true",
    args: ["--new"],
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.match(readContent(file), /^Exec=\/bin\/true --new\n/m);
});

test("target both writes two files, both marked as owned", async () => {
  const result = await createShortcut({
    name: "Both App",
    command: "/bin/true",
    target: "both",
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.files.length, 2);

  const expected = [
    path.join(desktopDir(), "Both App.desktop"),
    path.join(applicationsDir(), "Both App.desktop"),
  ];
  assert.deepEqual(result.files.slice().sort(), expected.slice().sort());
  for (const file of result.files) {
    assert.match(readContent(file), /^X-Electron-Shortcut=1\n$/m);
  }

  assert.ok(result.warnings.some((warning) => warning.includes("update-desktop-database")));
});

test("removeShortcut by name deletes the matching owned file", async () => {
  const file = path.join(desktopDir(), "Removable.desktop");
  writeDesktopFile(file, OWNED_CONTENT);

  const result = await removeShortcut({ name: "Removable" });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.files, [file]);
  assert.equal(fs.existsSync(file), false);
});

test("removeShortcut by file refuses a file without the ownership marker", async () => {
  const file = path.join(tmpDir, "Foreign.desktop");
  writeDesktopFile(file, FOREIGN_CONTENT);

  const result = await removeShortcut({ file });

  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some(
      (error) => error === `refusing to delete non-owned file: ${file}`
    ),
    JSON.stringify(result.errors)
  );
  assert.deepEqual(result.files, []);
  assert.ok(fs.existsSync(file));
});

test("removeShortcut by name refuses a same-name file without the ownership marker", async () => {
  const file = path.join(desktopDir(), "Foreign.desktop");
  writeDesktopFile(file, FOREIGN_CONTENT);

  const result = await removeShortcut({ name: "Foreign" });

  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some((error) => error.includes("refusing to delete non-owned file")),
    JSON.stringify(result.errors)
  );
  assert.deepEqual(result.files, []);
  assert.ok(fs.existsSync(file));
});

test("removeShortcut is idempotent when the file does not exist", async () => {
  const result = await removeShortcut({ name: "Never Created" });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.files, []);
  assert.ok(result.warnings.length > 0, JSON.stringify(result.warnings));
});

test("removeShortcut requires a name or a file", async () => {
  const result = await removeShortcut({});

  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some((error) => error === "name or file is required"),
    JSON.stringify(result.errors)
  );
});

test("listShortcuts only returns files with the ownership marker", async () => {
  const ownedDesktop = path.join(desktopDir(), "Owned.desktop");
  const foreignDesktop = path.join(desktopDir(), "Foreign.desktop");
  const ownedApp = path.join(applicationsDir(), "OwnedApp.desktop");
  const foreignApp = path.join(applicationsDir(), "ForeignApp.desktop");
  writeDesktopFile(ownedDesktop, OWNED_CONTENT);
  writeDesktopFile(foreignDesktop, FOREIGN_CONTENT);
  writeDesktopFile(ownedApp, OWNED_CONTENT);
  writeDesktopFile(foreignApp, FOREIGN_CONTENT);
  writeDesktopFile(path.join(desktopDir(), "notes.txt"), OWNED_CONTENT);

  const files = await listShortcuts();

  assert.deepEqual(files.slice().sort(), [ownedDesktop, ownedApp].sort());
});

test("desktop directory uses xdg-user-dir and falls back to ~/Desktop", async () => {
  const custom = path.join(tmpDir, "custom-desktop");
  customDesktopDir = custom;

  const first = await createShortcut({ name: "Custom", command: "/bin/true" });
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.deepEqual(first.files, [path.join(custom, "Custom.desktop")]);

  xdgShouldFail = true;
  const second = await createShortcut({ name: "Fallback", command: "/bin/true" });
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.deepEqual(second.files, [path.join(desktopDir(), "Fallback.desktop")]);

  xdgShouldFail = false;
  customDesktopDir = "";
  const third = await createShortcut({ name: "Empty Output", command: "/bin/true" });
  assert.equal(third.ok, true, JSON.stringify(third));
  assert.deepEqual(third.files, [path.join(desktopDir(), "Empty Output.desktop")]);
});

test("icons are found by priority and missing explicit icons only warn", async () => {
  const resourcesIcon = path.join(tmpDir, "resources");
  fs.mkdirSync(resourcesIcon, { recursive: true });
  fs.writeFileSync(path.join(resourcesIcon, "icon.png"), "fake-png");
  process.resourcesPath = resourcesIcon;

  const withIcon = await createShortcut({ name: "With Icon", command: "/bin/true" });
  assert.equal(withIcon.ok, true, JSON.stringify(withIcon));
  assert.match(
    readContent(path.join(desktopDir(), "With Icon.desktop")),
    new RegExp(`^Icon=${path.join(resourcesIcon, "icon.png").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\n`, "m")
  );

  const missing = await createShortcut({
    name: "No Icon",
    command: "/bin/true",
    icon: path.join(tmpDir, "does-not-exist.png"),
  });
  assert.equal(missing.ok, true, JSON.stringify(missing));
  assert.ok(missing.warnings.some((warning) => warning.includes("icon not found")));
  assert.doesNotMatch(
    readContent(path.join(desktopDir(), "No Icon.desktop")),
    /^Icon=/m
  );
});

test("a name containing a path separator is sanitized into the file name", async () => {
  const result = await createShortcut({
    name: "Tools/Utilities",
    command: "/bin/true",
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.files, [path.join(desktopDir(), "Tools-Utilities.desktop")]);
  assert.match(
    readContent(path.join(desktopDir(), "Tools-Utilities.desktop")),
    /^Name=Tools-Utilities\n/m
  );
});

test("createShortcut fails cleanly outside an Electron environment", async () => {
  const withoutName = await createShortcut();
  assert.equal(withoutName.ok, false);
  assert.ok(
    withoutName.errors.some((error) => error === "name is required"),
    JSON.stringify(withoutName.errors)
  );

  const withoutCommand = await createShortcut({ name: "No Electron" });
  assert.equal(withoutCommand.ok, false);
  assert.ok(
    withoutCommand.errors.some((error) => error.includes("command is required")),
    JSON.stringify(withoutCommand.errors)
  );
});

test("invalid options are reported as errors, not thrown exceptions", async () => {
  const badTarget = await createShortcut({
    name: "Bad Target",
    command: "/bin/true",
    target: "system",
  });
  assert.equal(badTarget.ok, false);
  assert.ok(
    badTarget.errors.some((error) => error === "invalid target: system"),
    JSON.stringify(badTarget.errors)
  );

  const badArgs = await createShortcut({
    name: "Bad Args",
    command: "/bin/true",
    args: "--flag",
  });
  assert.equal(badArgs.ok, false);
  assert.ok(
    badArgs.errors.some((error) => error === "args must be an array of strings"),
    JSON.stringify(badArgs.errors)
  );
});

test("newlines in a name are stripped instead of breaking the file", async () => {
  const result = await createShortcut({
    name: "Two\nLines",
    command: "/bin/true",
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.files, [path.join(desktopDir(), "TwoLines.desktop")]);
  const content = readContent(result.files[0]);
  assert.match(content, /^Name=TwoLines\n/m);
  assert.ok(!content.includes("Two\nLines"));
});

test("removeShortcut by name deletes owned files but keeps non-owned ones", async () => {
  const foreign = path.join(desktopDir(), "Mixed.desktop");
  const owned = path.join(applicationsDir(), "Mixed.desktop");
  writeDesktopFile(foreign, FOREIGN_CONTENT);
  writeDesktopFile(owned, OWNED_CONTENT);

  const result = await removeShortcut({ name: "Mixed" });

  assert.equal(result.ok, false);
  assert.deepEqual(result.files, [owned]);
  assert.equal(fs.existsSync(foreign), true);
  assert.equal(fs.existsSync(owned), false);
  assert.ok(
    result.errors.some((error) => error.includes("refusing to delete non-owned file")),
    JSON.stringify(result.errors)
  );
});

test("deleting an applications shortcut refreshes the desktop database", async () => {
  databaseRefreshFails = false;
  const file = path.join(applicationsDir(), "Refresh.desktop");
  writeDesktopFile(file, OWNED_CONTENT);

  const result = await removeShortcut({ name: "Refresh" });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(databaseRefreshCalls, [applicationsDir()]);
});

test("a successful database refresh adds no warning", async () => {
  databaseRefreshFails = false;

  const result = await createShortcut({
    name: "No Warning",
    command: "/bin/true",
    target: "applications",
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(databaseRefreshCalls, [applicationsDir()]);
});

test("listShortcuts ignores directories that end with .desktop", async () => {
  const owned = path.join(desktopDir(), "Real.desktop");
  const fakeDirectory = path.join(desktopDir(), "Folder.desktop");
  writeDesktopFile(owned, OWNED_CONTENT);
  fs.mkdirSync(fakeDirectory, { recursive: true });
  writeDesktopFile(path.join(fakeDirectory, "nested.desktop"), OWNED_CONTENT);

  const files = await listShortcuts();

  assert.deepEqual(files, [owned]);
});

test("removeShortcut by name handles desktop and applications dirs being the same", async () => {
  customDesktopDir = applicationsDir();
  const file = path.join(applicationsDir(), "Same.desktop");
  writeDesktopFile(file, OWNED_CONTENT);

  const result = await removeShortcut({ name: "Same" });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.deepEqual(result.files, [file]);
  assert.ok(
    !result.warnings.some((warning) => warning.includes("file not found")),
    JSON.stringify(result.warnings)
  );
});

test("sanitizeName throws on whitespace-only name", () => {
  assert.throws(
    () => sanitizeName("\n  \n"),
    /name must be a non-empty string without newlines/
  );
});

test("formatExecArg returns empty quotes for empty argument", async () => {
  const result = await createShortcut({
    name: "EmptyArg",
    command: "/bin/true",
    args: [""],
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  const content = readContent(result.files[0]);
  assert.match(content, /^Exec=\/bin\/true ""\n/m);
});

test("buildExec throws on empty command", () => {
  assert.throws(() => buildExec("", []), /command must be a non-empty string/);
});

test("formatExecArg returns empty quotes for null", () => {
  assert.equal(formatExecArg(null), '""');
});

test("buildExec treats non-array args as empty", () => {
  assert.equal(buildExec("/bin/true", null), "/bin/true");
});

test("getAppPath returns null without Electron", async () => {
  // 不 mock Electron，require("electron") 应该抛异常并被 catch
  const result = await createShortcut({ name: "NoElectron" });
  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some((error) => error.includes("command is required")),
    JSON.stringify(result.errors)
  );
});

test("isOwnedFile returns false for nonexistent file", () => {
  assert.equal(isOwnedFile(path.join(tmpDir, "does-not-exist.desktop")), false);
});

test("resolveCommand returns null for empty string", async () => {
  assert.equal(await resolveCommand(""), null);
});

test("removeShortcut rejects non-object options", async () => {
  const nullResult = await removeShortcut(null);
  assert.equal(nullResult.ok, false);
  assert.ok(
    nullResult.errors.some((e) => e === "name or file is required"),
    JSON.stringify(nullResult.errors)
  );

  const stringResult = await removeShortcut("not an object");
  assert.equal(stringResult.ok, false);
  assert.ok(
    stringResult.errors.some((e) => e === "name or file is required"),
    JSON.stringify(stringResult.errors)
  );
});

test("sanitizeName is applied to removeShortcut name", async () => {
  const result = await removeShortcut({ name: "\n  \n" });
  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some((error) =>
      error.includes("name must be a non-empty string without newlines")
    ),
    JSON.stringify(result.errors)
  );
});
