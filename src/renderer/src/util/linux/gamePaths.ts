import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { resolveExistingPath } from "../caseTolerantFs";
import getVortexPath, { type AppPath } from "../getVortexPath";
import { isInFolder } from "./isInFolder";
import { findLauncherMatch } from "./launcherLibrary";
import { getCompatDataPath, getWinePrefixPath, isWindowsExecutable } from "./proton";

/** The Windows user folders a game keeps its settings, saves and load order in */
export type GamePathId = "documents" | "appData" | "localAppData";

export interface IGameLocation {
  path?: string;
  executable?: string;
}

const IN_PREFIX: Record<GamePathId, string[]> = {
  documents: ["Documents"],
  appData: ["AppData", "Roaming"],
  localAppData: ["AppData", "Local"],
};

let locateGame: (gameId: string) => IGameLocation | undefined = () => undefined;
let getActiveGame: () => string | undefined = () => undefined;

/** The games each extension registered, by the extension's folder */
const extensionGames = new Map<string, Set<string>>();

/** Steam app ids by game folder; a folder keeps its id for as long as it exists */
const appIdCache = new Map<string, string>();

/** Provide the lookups for where a game is installed and which one is being managed */
export function initGamePaths(
  lookup: (gameId: string) => IGameLocation | undefined,
  activeGame: () => string | undefined = () => undefined,
): void {
  locateGame = lookup;
  getActiveGame = activeGame;
}

function readAppId(steamAppsPath: string, installDir: string): string | undefined {
  let entries: string[];
  try {
    entries = fs.readdirSync(steamAppsPath);
  } catch {
    return undefined;
  }
  for (const entry of entries) {
    const appId = /^appmanifest_(\d+)\.acf$/.exec(entry)?.[1];
    if (appId === undefined) {
      continue;
    }
    try {
      const manifest = fs.readFileSync(path.join(steamAppsPath, entry), "utf8");
      if (/"installdir"\s+"([^"]*)"/i.exec(manifest)?.[1] === installDir) {
        return appId;
      }
    } catch {
      // Steam may be rewriting it
    }
  }
  return undefined;
}

/**
 * The Proton or Wine prefix of a game, or undefined for anything that doesn't run in one.
 * `exists` is false for a Windows game that hasn't been started yet, as Proton only creates
 * the prefix then.
 */
function findPrefix(gameId: string): { userPath: string; exists: boolean } | undefined {
  if (process.platform === "win32") {
    return undefined;
  }
  const game = locateGame(gameId);
  if (game?.path === undefined) {
    return undefined;
  }
  // a Linux edition keeps its Linux folders, even if its Windows edition ran here before
  if (game.executable !== undefined && !isWindowsExecutable(game.executable)) {
    return undefined;
  }
  const gamePath = path.resolve(game.path);
  const isWindowsGame =
    game.executable !== undefined && hasWindowsProgram(gamePath, game.executable);
  return findSteamPrefix(gamePath, isWindowsGame) ?? findLauncherPrefix(gamePath);
}

/** An extension's program that isn't there says nothing: it may be a Linux edition we don't know. */
function hasWindowsProgram(gamePath: string, executable: string): boolean {
  if (fs.existsSync(resolveExistingPath(path.join(gamePath, executable)))) {
    return true;
  }
  try {
    return fs.readdirSync(gamePath).some(isWindowsExecutable);
  } catch {
    return false;
  }
}

/** The user's folder in a prefix: Proton's fixed one, or named after the user by plain Wine */
function findUserFolder(prefixPath: string): string {
  const usersPath = path.join(prefixPath, "drive_c", "users");
  let names: string[] = [];
  try {
    names = fs.readdirSync(usersPath).filter((name) => name.toLowerCase() !== "public");
  } catch {
    // not set up yet
  }
  const name =
    ["steamuser", os.userInfo().username].find((iter) => names.includes(iter)) ??
    names.sort()[0] ??
    "steamuser";
  return path.join(usersPath, name);
}

function findLauncherPrefix(gamePath: string): { userPath: string; exists: boolean } | undefined {
  const prefixPath = findLauncherMatch(gamePath)?.install.prefixPath;
  return prefixPath !== undefined
    ? {
        userPath: findUserFolder(prefixPath),
        exists: fs.existsSync(path.join(prefixPath, "system.reg")),
      }
    : undefined;
}

function findSteamPrefix(
  gamePath: string,
  isWindowsGame: boolean,
): { userPath: string; exists: boolean } | undefined {
  const commonPath = path.dirname(gamePath);
  const steamAppsPath = path.dirname(commonPath);
  if (path.basename(commonPath) !== "common" || path.basename(steamAppsPath) !== "steamapps") {
    return undefined;
  }

  const appId = appIdCache.get(gamePath) ?? readAppId(steamAppsPath, path.basename(gamePath));
  if (appId === undefined) {
    return undefined;
  }
  appIdCache.set(gamePath, appId);

  const prefixPath = getWinePrefixPath(getCompatDataPath(steamAppsPath, appId));
  // written by Wine itself; folders alone could have been made by anything
  const exists = fs.existsSync(path.join(prefixPath, "system.reg"));
  if (!exists && !isWindowsGame) {
    return undefined;
  }
  return { userPath: path.join(prefixPath, "drive_c", "users", "steamuser"), exists };
}

/**
 * Where a game sees one of the Windows user folders: inside its Proton prefix if it runs in
 * one, otherwise the same folder Vortex itself uses.
 */
export function getGamePath(gameId: string, id: GamePathId): string {
  const prefix = findPrefix(gameId);
  return prefix !== undefined ? path.join(prefix.userPath, ...IN_PREFIX[id]) : getVortexPath(id);
}

/**
 * Whether the game runs through Proton but has no prefix yet. Nothing may be written to its
 * folders until it has been started once, or Proton finds a half-made prefix.
 */
export function isGamePrefixMissing(gameId: string): boolean {
  return findPrefix(gameId)?.exists === false;
}

/** Remember which extension supports a game, so its folder lookups can be answered for that game */
export function assignGameToExtension(extensionPath: string, gameId: string): void {
  const games = extensionGames.get(extensionPath) ?? new Set<string>();
  games.add(gameId);
  extensionGames.set(extensionPath, games);
}

function isGamePathId(id: AppPath): id is GamePathId {
  return id in IN_PREFIX;
}

/** The games being asked about right now, innermost last */
const askedGames: string[] = [];

/**
 * Run something an extension provides for one game. Folders the extension asks for meanwhile
 * are that game's, even if it supports others and one of those is being managed.
 */
export function withGame<T>(gameId: string, callback: () => T): T {
  const leave = () => {
    askedGames.splice(askedGames.lastIndexOf(gameId), 1);
  };
  askedGames.push(gameId);
  let result: T;
  try {
    result = callback();
  } catch (err) {
    leave();
    throw err;
  }
  const then = (result as PromiseLike<unknown> | undefined)?.then;
  if (typeof then === "function") {
    then.call(result, leave, leave);
  } else {
    leave();
  }
  return result;
}

/**
 * getVortexPath as a game extension sees it. Extensions ask for "documents" meaning the folder
 * their game uses, which under Proton is inside the game's prefix. A prefix that has yet to be
 * set up isn't handed out, as the extension might create folders in it.
 */
export function getExtensionPath(extensionPath: string, id: AppPath): string {
  const games = extensionGames.get(extensionPath);
  if (process.platform === "win32" || games === undefined || !isGamePathId(id)) {
    return getVortexPath(id);
  }
  const gameId =
    [getActiveGame(), ...askedGames].findLast(
      (candidate) => candidate !== undefined && games.has(candidate),
    ) ?? [...games].find((candidate) => locateGame(candidate)?.path !== undefined);
  return gameId !== undefined && !isGamePrefixMissing(gameId)
    ? getGamePath(gameId, id)
    : getVortexPath(id);
}

/**
 * Translate a path below one of the Linux user folders to the same place in the game's prefix.
 * Needed where an extension put the path together before its game was known.
 */
export function toGameFolder(gameId: string, input: string): string {
  const prefix = findPrefix(gameId);
  const gamePath = locateGame(gameId)?.path;
  if (
    prefix === undefined ||
    // any of these can be below a user folder without being what the extension meant
    [gamePath, path.resolve(prefix.userPath, "..", "..", ".."), getVortexPath("userData")].some(
      (folder) => folder !== undefined && isInFolder(folder, input),
    )
  ) {
    return input;
  }
  const appData = getVortexPath("appData");
  const folders: Array<[string, string[]]> = [
    [getVortexPath("documents"), IN_PREFIX.documents],
    [appData, IN_PREFIX.appData],
    [getVortexPath("localAppData"), IN_PREFIX.localAppData],
    // extensions get to these from the roaming folder
    [path.resolve(appData, "..", "LocalLow"), ["AppData", "LocalLow"]],
    [path.resolve(appData, "..", "Local"), IN_PREFIX.localAppData],
  ];
  const match = folders
    .filter(([linuxFolder]) => isInFolder(linuxFolder, input))
    .sort(([lhs], [rhs]) => rhs.length - lhs.length)[0];
  return match !== undefined
    ? path.join(prefix.userPath, ...match[1], path.relative(match[0], input))
    : input;
}

/** Whether a path lies in the folders Proton has yet to create for the game */
export function isInMissingPrefix(gameId: string, input: string): boolean {
  const prefix = findPrefix(gameId);
  return prefix?.exists === false && isInFolder(prefix.userPath, input);
}

/** Whether a path lies in the user folders of the game's prefix */
export function isInPrefix(gameId: string, input: string): boolean {
  const prefix = findPrefix(gameId);
  return prefix !== undefined && isInFolder(prefix.userPath, input);
}
