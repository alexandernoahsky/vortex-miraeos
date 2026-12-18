import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

import { afterEach, describe, expect } from "vitest";

import { test } from "../../../test-utils/gamebryoTest";
import { makeTempDir } from "../../../test-utils/tempDir";
import { initGamePaths } from "../../../util/linux/gamePaths";
import { iniFiles } from "../../ini_prep/gameSupport";
import { getIniFilePath } from "../../installer_fomod_shared/utils/gameSupport";
import { initGameSupport, pluginPath } from "./gameSupport";

afterEach(() => {
  initGamePaths(() => undefined);
});

describe.skipIf(process.platform === "win32")("Skyrim SE under Proton", () => {
  test("keeps its load order and INI files in the prefix", async ({ makeGamebryo }) => {
    const steamApps = path.join(await makeTempDir("library-"), "steamapps");
    const gamePath = path.join(steamApps, "common", "Skyrim Special Edition");
    const user = path.join(steamApps, "compatdata/489830/pfx/drive_c/users/steamuser");
    await mkdir(gamePath, { recursive: true });
    await mkdir(user, { recursive: true });
    await writeFile(path.join(steamApps, "compatdata/489830/pfx/system.reg"), "");
    await writeFile(
      path.join(steamApps, "appmanifest_489830.acf"),
      '"AppState"\n{\n"installdir" "Skyrim Special Edition"\n}\n',
    );
    initGamePaths(() => ({ path: gamePath, executable: "SkyrimSE.exe" }));
    const harness = makeGamebryo();
    await initGameSupport(harness.api);

    expect(pluginPath("skyrimse")).toBe(path.join(user, "AppData/Local/Skyrim Special Edition"));
    const myGames = path.join(user, "Documents", "My Games", "Skyrim Special Edition");
    expect(iniFiles("skyrimse", { path: gamePath, store: "steam" })).toContain(
      path.join(myGames, "Skyrim.ini"),
    );
    expect(path.dirname(getIniFilePath("skyrimse"))).toBe(myGames);
  });
});
