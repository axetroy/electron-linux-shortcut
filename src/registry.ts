import fs from "node:fs";
import path from "node:path";
import childProcess from "node:child_process";
import { OWNER_MARKER } from "./desktop-entry.js";

/** The single ownership check used by create, remove and list. */
export function isOwnedFile(filePath: string): boolean {
  try {
    const content = fs.readFileSync(filePath, "utf8");
    return content.split(/\r?\n/).some((line) => line.trim() === OWNER_MARKER);
  } catch {
    return false;
  }
}

export function pathExists(filePath: string): boolean {
  try {
    fs.accessSync(filePath);
    return true;
  } catch {
    return false;
  }
}

export function writeFile(filePath: string, content: string, mode: number): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  fs.chmodSync(filePath, mode);
}

export function removeFile(filePath: string): void {
  fs.unlinkSync(filePath);
}

export interface RefreshResult {
  ok: boolean;
  error: Error | null;
}

/** Best-effort database refresh; never throws. */
export function refreshDatabase(directory: string): Promise<RefreshResult> {
  return new Promise((resolve) => {
    try {
      childProcess.execFile("update-desktop-database", [directory], (error) => {
        resolve({ ok: !error, error: error || null });
      });
    } catch (error) {
      resolve({ ok: false, error: error as Error });
    }
  });
}

export function listOwnedFiles(directories: string[]): string[] {
  const files: string[] = [];
  for (const dir of directories) {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".desktop")) {
        continue;
      }
      const filePath = path.join(dir, entry.name);
      if (isOwnedFile(filePath)) {
        files.push(filePath);
      }
    }
  }
  return [...new Set(files)];
}
