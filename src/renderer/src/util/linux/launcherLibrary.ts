import { realpathSync } from "node:fs";
import * as path from "node:path";

import { readHeroicLibrary } from "./heroic";
import { isInFolder } from "./isInFolder";
import type { ILauncherInstall } from "./launcherInstall";
import { readLutrisLibrary } from "./lutris";
import { getWinePrefixPath } from "./proton";
import { isRegisteredInPrefix } from "./wineRegistry";

/** Hands a launcher's URL to the launcher */
export const URL_OPENER = "xdg-open";

interface IKnownInstall {
  install: ILauncherInstall;
  /** without symlinks */
  gamePath: string;
  prefixPath: string | undefined;
}

let known: IKnownInstall[] | undefined;

/** Resolve symlinks, also for a path that has yet to be created. */
function toRealPath(input: string): string {
  try {
    return realpathSync(input);
  } catch {
    const parent = path.dirname(input);
    return parent === input ? input : path.join(toRealPath(parent), path.basename(input));
  }
}

function loadLibrary(): IKnownInstall[] {
  const installs =
    process.platform === "win32" ? [] : [...readHeroicLibrary(), ...readLutrisLibrary()];
  known = installs.map((install) => ({
    install,
    gamePath: toRealPath(install.gamePath),
    prefixPath: install.prefixPath !== undefined ? toRealPath(install.prefixPath) : undefined,
  }));
  return known;
}

export function reloadLauncherLibrary(): ILauncherInstall[] {
  return loadLibrary().map(({ install }) => install);
}

/** The games installed with Heroic and Lutris, as of the last game scan */
export function getLauncherInstalls(): ILauncherInstall[] {
  return (known ?? loadLibrary()).map(({ install }) => install);
}

/**
 * The install a path belongs to. `isGame` is false if it only lies in the install's prefix or is
 * registered there, as games are that a store's own program installed, such as the EA app.
 */
export function findLauncherMatch(
  input: string,
): { install: ILauncherInstall; isGame: boolean } | undefined {
  const all = known ?? loadLibrary();
  if (all.length === 0) {
    return undefined;
  }
  const realPath = toRealPath(input);
  const game = all
    .filter(({ gamePath }) => isInFolder(gamePath, realPath))
    .sort((lhs, rhs) => rhs.gamePath.length - lhs.gamePath.length)[0];
  if (game !== undefined) {
    return { install: game.install, isGame: true };
  }
  const withPrefix = all.filter(({ prefixPath }) => prefixPath !== undefined);
  const owner =
    withPrefix.find(({ prefixPath }) => isInFolder(prefixPath, realPath)) ??
    withPrefix.find(({ prefixPath }) => isRegisteredInPrefix(prefixPath, realPath));
  return owner !== undefined ? { install: owner.install, isGame: false } : undefined;
}

/** How to run a Windows program in the prefix of an install. */
export function buildLauncherCommand(
  install: ILauncherInstall,
  exePath: string,
  args: string[],
  env: Record<string, string> | undefined,
): { executable: string; args: string[]; env: Record<string, string> } {
  const { runner, prefixPath } = install;
  if (runner === undefined || prefixPath === undefined) {
    throw new Error(
      `The Wine or Proton version set for ${install.name} wasn't found. Choose another one in ` +
        `${install.launcher === "heroic" ? "Heroic" : "Lutris"}, then refresh the games in Vortex.`,
    );
  }
  if (runner.type === "wine") {
    return {
      executable: runner.bin,
      args: [exePath, ...args],
      env: { ...env, WINEPREFIX: prefixPath },
    };
  }
  const compatDataPath = path.dirname(prefixPath);
  return {
    executable: runner.bin,
    args: ["run", exePath, ...args],
    env: {
      ...env,
      STEAM_COMPAT_DATA_PATH: compatDataPath,
      // Proton insists on it, but only looks for Steam's own libraries there
      STEAM_COMPAT_CLIENT_INSTALL_PATH: compatDataPath,
      WINEPREFIX: getWinePrefixPath(compatDataPath),
    },
  };
}
