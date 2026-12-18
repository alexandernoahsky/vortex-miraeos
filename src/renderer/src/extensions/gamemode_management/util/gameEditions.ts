import { statSync } from "node:fs";
import * as path from "node:path";

import { resolvePathCaseSync } from "../../../util/resolvePathCase";

/**
 * Programs of games that come in a Linux and a Windows edition. Steam installs either one on
 * Linux, but the game's extension names the program of only one of them. Each entry lists what
 * can stand in for each other, the one to start first. Names are from Steam's launch options.
 */
const EDITIONS: string[][] = [
  ["7DaysToDie.sh", "7DaysToDie.x86_64", "7DaysToDie.exe"],
  ["BattleTech", "BattleTech.exe", "BattleTechLauncher.exe"],
  [
    "_linux/darkest.bin.x86_64",
    "_linux/darkest.bin.x86",
    "_windows/win64/Darkest.exe",
    "_windowsnosteam/win64/Darkest.exe",
  ],
  ["bin/x64/factorio", "bin/x64/Factorio.exe"],
  ["Grimrock.bin.x86", "grimrock.exe"],
  ["KSP.x86_64", "KSP_x64.exe"],
  ["OxygenNotIncluded", "OxygenNotIncluded.exe"],
  ["PillarsOfEternityII", "PillarsOfEternityII.exe"],
  ["PrisonArchitect", "Prison Architect64.exe"],
  ["RimWorldLinux", "start_RimWorld.sh", "RimWorld", "RimWorldWin64.exe"],
  ["linux/run-client.sh", "win64/starbound.exe"],
  ["StardewValley", "Stardew Valley.exe"],
  ["StardewModdingAPI", "StardewModdingAPI.exe"],
  ["tf.sh", "tf_win64.exe"],
  [
    "ModLauncher.bin.x86_64",
    "ModLauncher.bin.x86",
    "ModLauncher.exe",
    "Torchlight2.bin.x86_64",
    "Torchlight2.bin.x86",
    "Torchlight2.exe",
  ],
  ["linux64/aces", "win64/aces.exe"],
  [
    "launcher",
    "bin/witcher2.exe",
    "bin/userContentManager.exe",
    "saferun.sh",
    "tenfoot-launcher",
    "desktop-launcher",
  ],
  ["testandlaunch", "X4", "X4.exe", "XRebirth.exe"],
  ["mb_warband_linux", "mb_warband.exe"],
  ["bin/linux-x86/nwmain-linux", "bin/win32/nwmain.exe"],
  ["KOTOR2", "swkotor2.exe"],
  ["Shadowrun", "Shadowrun.exe"],
  ["MarsSteam", "MarsSteam.exe"],
];

const editionsByName = new Map(
  EDITIONS.flatMap((names) => names.map((name) => [name.toLowerCase(), names])),
);

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

/** The program of the edition that is installed, if it isn't the one asked for. */
export function findOtherEdition(gamePath: string, program: string): string | undefined {
  if (process.platform === "win32") {
    return undefined;
  }
  const names = editionsByName.get(program.replace(/\\/g, "/").toLowerCase());
  return names
    ?.map((name) => resolvePathCaseSync(gamePath, name))
    .find((name) => isFile(path.join(gamePath, name)));
}
