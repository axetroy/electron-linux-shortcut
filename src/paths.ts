import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import childProcess from "node:child_process";

export function getHomeDir(): string {
  return process.env.HOME || os.homedir();
}

/** Run a command without a shell, rejecting on failure. */
function runCommand(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    childProcess.execFile(command, args, (error, stdout) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(String(stdout || ""));
    });
  });
}

function firstLine(output: string): string {
  return String(output).trim().split(/\r?\n/)[0].trim();
}

/** Probe the user's desktop directory, falling back to `~/Desktop`. */
export async function getDesktopDir(): Promise<string> {
  const fallback = path.join(getHomeDir(), "Desktop");
  try {
    return firstLine(await runCommand("xdg-user-dir", ["DESKTOP"])) || fallback;
  } catch {
    return fallback;
  }
}

export function getApplicationsDir(): string {
  return path.join(getHomeDir(), ".local", "share", "applications");
}

/** Return an absolute command path, or null when a bare command cannot be found. */
export async function resolveCommand(command: unknown): Promise<string | null> {
  if (typeof command !== "string") {
    return null;
  }

  const trimmed = command.trim();
  if (!trimmed) {
    return null;
  }
  if (path.isAbsolute(trimmed)) {
    return trimmed;
  }

  try {
    return firstLine(await runCommand("which", [trimmed])) || null;
  } catch {
    return null;
  }
}

export function isFile(filePath: string): boolean {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}
