import * as path from "path";

import { util } from "@nexusmods/vortex-api";

const GAME_FOLDER = path.join("Obsidian Entertainment", "Pillars of Eternity II");

/**
 * Where the game keeps its settings, which is up to Unity. Looked up on use, because the folder
 * depends on where the game was found.
 */
export function gameDataPath(): string {
  const appData = util.getVortexPath("appData");
  const isLinuxEdition = process.platform !== "win32" && !appData.includes("/drive_c/");
  return isLinuxEdition
    ? path.join(appData, "unity3d", GAME_FOLDER)
    : path.resolve(appData, "..", "LocalLow", GAME_FOLDER);
}
