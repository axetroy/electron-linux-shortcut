import type { RemoveOptions, ShortcutOptions, ShortcutResult } from "electron-linux-shortcut";
import { createShortcut, listShortcuts, removeShortcut } from "electron-linux-shortcut";

const createOptions: ShortcutOptions = {
  name: "MyApp",
  command: "/usr/bin/myapp",
  args: ["--flag"],
  icon: "/tmp/icon.png",
  target: "both",
  overwrite: true,
};

const removeOptions: RemoveOptions = { file: "/tmp/MyApp.desktop" };

const created: Promise<ShortcutResult> = createShortcut(createOptions);
const noArgCreate: Promise<ShortcutResult> = createShortcut();
const removed: Promise<ShortcutResult> = removeShortcut(removeOptions);
const listed: Promise<string[]> = listShortcuts();

// @ts-expect-error target only accepts the documented literals
const invalidTarget: ShortcutOptions = { target: "system" };
// @ts-expect-error args must be an array of strings
const invalidArgs: ShortcutOptions = { args: "--flag" };

void created;
void noArgCreate;
void removed;
void listed;
void invalidTarget;
void invalidArgs;
