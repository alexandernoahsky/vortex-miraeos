import { existsSync, readFileSync, statSync } from "node:fs";

import { getErrorMessageOrDefault } from "@vortex/shared";

import getVortexPath from "../getVortexPath";
import { log } from "../log";

/** A game that one of the Linux launchers for other stores has installed */
export interface ILauncherInstall {
  launcher: "heroic" | "lutris";
  /** id of the store in Vortex */
  store: string;
  /** id of the game in that store */
  appid: string;
  name: string;
  gamePath: string;
  executable?: string;
  /** whether this is the Windows edition, which runs through Wine or Proton */
  windows: boolean;
  /** the folder holding drive_c and system.reg */
  prefixPath?: string;
  runner?: { type: "wine" | "proton"; bin: string };
  /** opening this starts the game */
  launchUrl: string;
  catalogItemId?: string;
  catalogNamespace?: string;
}

export function isFolder(input: unknown): input is string {
  try {
    return typeof input === "string" && input !== "" && statSync(input).isDirectory();
  } catch {
    return false;
  }
}

/** What was last read from each file */
const lastRead = new Map<string, unknown>();

/**
 * Read a launcher's file; undefined if it isn't there. If it can't be read or understood, the
 * launcher is probably writing it right now, so the last contents still count.
 */
export function readLauncherData<T>(filePath: string, read: () => T): T | undefined {
  if (!existsSync(filePath)) {
    lastRead.delete(filePath);
    return undefined;
  }
  try {
    const result = read();
    lastRead.set(filePath, result);
    return result;
  } catch (err) {
    log("warn", "failed to read a launcher's file", {
      filePath,
      error: getErrorMessageOrDefault(err),
    });
    return lastRead.get(filePath) as T | undefined;
  }
}

export function readLauncherFile(filePath: string, parse: (text: string) => unknown): any {
  return readLauncherData(filePath, () => parse(readFileSync(filePath, "utf8"))) ?? undefined;
}

export function expandHome(input: string): string {
  return input.replace(/^~(?=\/|$)/, getVortexPath("home"));
}
