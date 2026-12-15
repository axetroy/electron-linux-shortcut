import path from "node:path";

import * as desktopEntry from "./desktop-entry.js";
import * as paths from "./paths.js";
import * as icon from "./icon.js";
import * as registry from "./registry.js";
import { getElectronApp, type ElectronAppLike } from "./electron.js";

export interface ShortcutOptions {
  /** 快捷方式显示名称。默认取 app.getName() */
  name?: string;
  /** 要执行的命令。默认 app.getPath("exe") */
  command?: string;
  /** 命令参数。默认 [] */
  args?: string[];
  /** 图标绝对路径。默认自动查找应用自带图标，找不到则省略 Icon 字段 */
  icon?: string;
  /** 写入位置。默认 "desktop" */
  target?: "desktop" | "applications" | "both";
  /** 目标文件已存在时是否覆盖。默认 true */
  overwrite?: boolean;
}

export interface RemoveOptions {
  /** 按名称查找并删除，会在桌面目录和应用目录下搜索同名 .desktop 文件 */
  name?: string;
  /** 显式指定 .desktop 文件绝对路径，优先级高于 name */
  file?: string;
}

export interface ShortcutResult {
  ok: boolean;
  /** 创建时：写入的文件路径列表；卸载时：删除的文件路径列表 */
  files: string[];
  warnings: string[];
  errors: string[];
}

type Target = "desktop" | "applications";

function getDefaultName(app: ElectronAppLike | null): string | null {
  if (!app?.getName) {
    return null;
  }
  try {
    return app.getName() || null;
  } catch {
    return null;
  }
}

function getExePath(app: ElectronAppLike | null): string | null {
  if (!app?.getPath) {
    return null;
  }
  try {
    return app.getPath("exe") || null;
  } catch {
    return null;
  }
}

function normalizeTargets(target: ShortcutOptions["target"]): Target[] {
  if (target === undefined || target === null) {
    return ["desktop"];
  }
  if (target === "desktop" || target === "applications") {
    return [target];
  }
  if (target === "both") {
    return ["desktop", "applications"];
  }
  throw new Error(`invalid target: ${String(target)}`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function finalize(result: ShortcutResult): ShortcutResult {
  result.ok = result.errors.length === 0;
  return result;
}

export async function createShortcut(
  options: ShortcutOptions = {}
): Promise<ShortcutResult> {
  const result: ShortcutResult = {
    ok: true,
    files: [],
    warnings: [],
    errors: [],
  };

  try {
    if (options === null || typeof options !== "object") {
      throw new Error("options must be an object");
    }

    const app = getElectronApp();

    const name =
      typeof options.name === "string" && options.name.trim()
        ? options.name
        : getDefaultName(app);
    if (!name || !String(name).trim()) {
      result.errors.push("name is required");
      return finalize(result);
    }

    let safeName: string;
    try {
      safeName = desktopEntry.sanitizeName(name);
    } catch (error) {
      result.errors.push(errorMessage(error));
      return finalize(result);
    }

    const commandProvided =
      typeof options.command === "string" && options.command.trim() !== "";
    const command = commandProvided ? options.command : getExePath(app);
    if (!command) {
      result.errors.push("command is required: app.getPath('exe') is unavailable");
      return finalize(result);
    }

    const resolvedCommand = await paths.resolveCommand(command);
    if (!resolvedCommand) {
      result.errors.push(`command not found: ${command}`);
      return finalize(result);
    }

    const args = options.args === undefined ? [] : options.args;
    if (!Array.isArray(args)) {
      result.errors.push("args must be an array of strings");
      return finalize(result);
    }

    let iconPath: string | null = null;
    if (options.icon !== undefined && options.icon !== null && options.icon !== "") {
      if (icon.validateIcon(options.icon)) {
        iconPath = options.icon;
      } else {
        result.warnings.push(`icon not found: ${options.icon}`);
      }
    } else {
      iconPath = icon.findDefaultIcon();
    }

    const targets = normalizeTargets(options.target);
    const overwrite = options.overwrite !== false;

    let exec: string;
    try {
      exec = desktopEntry.buildExec(resolvedCommand, args);
    } catch (error) {
      result.errors.push(errorMessage(error));
      return finalize(result);
    }

    const content = desktopEntry.buildDesktopEntry({
      name: safeName,
      exec,
      icon: iconPath,
      startupWMClass: commandProvided ? null : safeName,
    });

    // Resolve all destinations before writing so a rejected target never
    // leaves a partially created shortcut behind.
    const planned: Array<{ target: Target; dir: string; filePath: string }> = [];
    for (const target of targets) {
      const dir =
        target === "desktop"
          ? await paths.getDesktopDir()
          : paths.getApplicationsDir();
      planned.push({ target, dir, filePath: path.join(dir, `${safeName}.desktop`) });
    }

    for (const item of planned) {
      if (!registry.pathExists(item.filePath)) {
        continue;
      }
      if (!overwrite) {
        result.errors.push(`file exists: ${item.filePath}`);
      } else if (!registry.isOwnedFile(item.filePath)) {
        result.errors.push(`refusing to overwrite non-owned file: ${item.filePath}`);
      }
    }
    if (result.errors.length > 0) {
      return finalize(result);
    }

    for (const item of planned) {
      try {
        registry.writeFile(
          item.filePath,
          content,
          item.target === "desktop" ? 0o755 : 0o644
        );
        result.files.push(item.filePath);
      } catch (error) {
        result.errors.push(`failed to write ${item.filePath}: ${errorMessage(error)}`);
        return finalize(result);
      }
    }

    for (const item of planned) {
      if (item.target !== "applications") {
        continue;
      }
      const refreshed = await registry.refreshDatabase(item.dir);
      if (!refreshed.ok) {
        result.warnings.push(
          `failed to refresh desktop database: ${errorMessage(refreshed.error)}`
        );
      }
    }
  } catch (error) {
    result.errors.push(errorMessage(error));
  }

  return finalize(result);
}

async function deleteIfOwned(
  filePath: string,
  result: ShortcutResult,
  applicationsDir: string
): Promise<void> {
  if (!registry.pathExists(filePath)) {
    result.warnings.push(`file not found: ${filePath}`);
    return;
  }

  if (!registry.isOwnedFile(filePath)) {
    result.errors.push(`refusing to delete non-owned file: ${filePath}`);
    return;
  }

  try {
    registry.removeFile(filePath);
  } catch (error) {
    result.errors.push(`failed to delete ${filePath}: ${errorMessage(error)}`);
    return;
  }
  result.files.push(filePath);

  if (path.dirname(filePath) === applicationsDir) {
    const refreshed = await registry.refreshDatabase(applicationsDir);
    if (!refreshed.ok) {
      result.warnings.push(
        `failed to refresh desktop database: ${errorMessage(refreshed.error)}`
      );
    }
  }
}

export async function removeShortcut(
  options: RemoveOptions = {}
): Promise<ShortcutResult> {
  const result: ShortcutResult = {
    ok: true,
    files: [],
    warnings: [],
    errors: [],
  };

  try {
    if (!options || typeof options !== "object") {
      result.errors.push("name or file is required");
      return finalize(result);
    }

    const applicationsDir = paths.getApplicationsDir();

    if (options.file) {
      await deleteIfOwned(
        path.resolve(String(options.file)),
        result,
        applicationsDir
      );
      return finalize(result);
    }

    if (options.name) {
      let safeName: string;
      try {
        safeName = desktopEntry.sanitizeName(options.name);
      } catch (error) {
        result.errors.push(errorMessage(error));
        return finalize(result);
      }

      const desktopDir = await paths.getDesktopDir();
      const fileName = `${safeName}.desktop`;
      const candidates = [
        ...new Set([
          path.join(desktopDir, fileName),
          path.join(applicationsDir, fileName),
        ]),
      ];

      let found = false;
      for (const candidate of candidates) {
        if (!registry.pathExists(candidate)) {
          continue;
        }
        found = true;
        await deleteIfOwned(candidate, result, applicationsDir);
      }
      if (!found) {
        result.warnings.push(`no shortcut found for name: ${options.name}`);
      }
      return finalize(result);
    }

    result.errors.push("name or file is required");
  } catch (error) {
    result.errors.push(errorMessage(error));
  }

  return finalize(result);
}

export async function listShortcuts(): Promise<string[]> {
  try {
    const desktopDir = await paths.getDesktopDir();
    const applicationsDir = paths.getApplicationsDir();
    return registry.listOwnedFiles([desktopDir, applicationsDir]);
  } catch {
    return [];
  }
}
