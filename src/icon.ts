import path from "node:path";
import { isFile } from "./paths.js";
import { getAppPath } from "./electron.js";

/** Look for an icon shipped with the app; return null when none exists. */
export function findDefaultIcon(): string | null {
  const candidates: string[] = [];

  // `resourcesPath` is injected by Electron and is not part of @types/node.
  const resourcesPath = (process as typeof process & { resourcesPath?: string })
    .resourcesPath;
  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, "icon.png"));
  }

  const appPath = getAppPath();
  if (appPath) {
    candidates.push(path.join(appPath, "build", "icon.png"));
    candidates.push(path.join(appPath, "icon.png"));
  }

  return candidates.find(isFile) || null;
}

/** True only when the given icon points at an existing file. */
export function validateIcon(iconPath: unknown): boolean {
  return typeof iconPath === "string" && iconPath.length > 0 && isFile(iconPath);
}
