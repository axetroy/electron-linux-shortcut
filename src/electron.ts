import { createRequire } from "node:module";

// Electron is a CommonJS package and only exists at runtime inside Electron.
// createRequire keeps the lazy lookup working from an ESM module.
const require = createRequire(import.meta.url);

export interface ElectronAppLike {
  getName?: () => string;
  getPath?: (name: string) => string;
  getAppPath?: () => string;
}

export function getElectronApp(): ElectronAppLike | null {
  try {
    const electron = require("electron") as { app?: ElectronAppLike };
    return electron && electron.app ? electron.app : null;
  } catch {
    return null;
  }
}

export function getAppPath(): string | null {
  try {
    return getElectronApp()?.getAppPath?.() || null;
  } catch {
    return null;
  }
}
