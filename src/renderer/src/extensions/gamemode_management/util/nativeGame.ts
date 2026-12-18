import { existsSync, mkdirSync } from "node:fs";
import { stat } from "node:fs/promises";
import * as path from "node:path";

import PromiseBB from "bluebird";

import type { IGame } from "../../../types/IGame";
import type { ITool } from "../../../types/ITool";
import { resolveExistingPath } from "../../../util/caseTolerantFs";
import { SetupError } from "../../../util/CustomErrors";
import {
  isInPrefix,
  isInMissingPrefix,
  toGameFolder,
  withGame,
} from "../../../util/linux/gamePaths";
import { resolvePathCase, resolvePathCaseSync } from "../../../util/resolvePathCase";
import { findOtherEdition } from "./gameEditions";

/** Rejects unless every file exists below basePath, spelled the way Windows would accept it. */
export async function verifyRequiredFiles(
  requiredFiles: string[] | undefined,
  basePath: string,
): Promise<void> {
  for (const file of requiredFiles ?? []) {
    const relPath = process.platform === "win32" ? file : await resolvePathCase(basePath, file);
    try {
      await stat(path.join(basePath, relPath));
    } catch (err) {
      if (findOtherEdition(basePath, file) === undefined) {
        throw err;
      }
    }
  }
}

function adaptExecutable(tool: ITool): void {
  if (typeof tool.executable !== "function") {
    return;
  }
  const executable = tool.executable.bind(tool) as ITool["executable"];
  tool.executable = (discoveredPath?: string) => {
    const result = executable(discoveredPath);
    if (discoveredPath === undefined || typeof result !== "string") {
      return result;
    }
    const relPath = resolvePathCaseSync(discoveredPath, result);
    return existsSync(path.join(discoveredPath, relPath))
      ? relPath
      : (findOtherEdition(discoveredPath, result) ?? relPath);
  };
}

/**
 * Game extensions are written for Windows, where the case of a file name doesn't matter. Make
 * the paths this one reports match what is on a case-sensitive disk.
 */
export function adaptGame(game: IGame): IGame {
  if (process.platform === "win32") {
    return game;
  }
  adaptExecutable(game);
  game.supportedTools?.forEach(adaptExecutable);

  if (typeof game.queryModPath === "function") {
    const queryModPath = game.queryModPath.bind(game) as IGame["queryModPath"];
    game.queryModPath = (gamePath: string) => {
      const result = withGame(game.id, () => queryModPath(gamePath));
      if (typeof result !== "string" || gamePath === undefined) {
        return result;
      }
      return path.isAbsolute(result)
        ? resolveExistingPath(toGameFolder(game.id, result))
        : resolvePathCaseSync(gamePath, result);
    };
  }

  if (typeof game.setup === "function") {
    const setup = game.setup.bind(game) as IGame["setup"];
    game.setup = (discovery) => {
      const modPath: string | undefined = game.queryModPath?.(discovery.path);
      const inUserFolder = typeof modPath === "string" && path.isAbsolute(modPath);
      return inUserFolder && isInMissingPrefix(game.id, modPath)
        ? PromiseBB.reject(
            new SetupError(
              "Start the game once the way you usually do, quit it, then try again. " +
                "Proton or Wine creates the folder for this game's mods the first time it starts.",
            ),
          )
        : PromiseBB.resolve(withGame(game.id, () => setup(discovery))).tap(() => {
            // the extension may have created it in the Linux folder it asked for too early
            if (inUserFolder && isInPrefix(game.id, modPath)) {
              mkdirSync(modPath, { recursive: true });
            }
          });
    };
  }
  return game;
}
