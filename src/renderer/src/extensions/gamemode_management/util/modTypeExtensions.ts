import * as path from "node:path";

import type PromiseBB from "bluebird";

import type { IInstruction, IModTypeOptions } from "../../../types/IExtensionContext";
import type { IGame, IModType } from "../../../types/IGame";
import { resolveExistingPath } from "../../../util/caseTolerantFs";
import { toGameFolder, withGame } from "../../../util/linux/gamePaths";

const modTypeExtensions: IModType[] = [];

export function getModTypeExtensions(): IModType[] {
  return modTypeExtensions;
}

/**
 * get information about a mod type
 * will return undefined if the id does not refer to a known mod type.
 * Also the default modType (empty string) for a game has no info structure like this
 * and will thus also return undefined
 * @param id mod type id
 * @returns details about the mod type, if available, undefined otherwise
 */
export function getModType(id: string): IModType {
  return modTypeExtensions.find((iter) => iter.typeId === id);
}

/** extensions are written for Windows, where the case of the folder name doesn't matter */
function nativeModPath(game: IGame, modPath: string): string {
  return process.platform !== "win32" && typeof modPath === "string" && path.isAbsolute(modPath)
    ? resolveExistingPath(toGameFolder(game.id, modPath))
    : modPath;
}

export function registerModType(
  id: string,
  priority: number,
  isSupported: (gameId: string) => boolean,
  getPath: (game: IGame) => string,
  test: (instructions: IInstruction[]) => PromiseBB<boolean>,
  options?: IModTypeOptions,
) {
  modTypeExtensions.push({
    typeId: id,
    priority,
    isSupported,
    getPath: (game: IGame) =>
      nativeModPath(
        game,
        withGame(game.id, () => getPath(game)),
      ),
    test,
    options: options || {},
  });
}
