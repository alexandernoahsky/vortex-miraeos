import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { describe, expect, onTestFinished, vi } from "vitest";

const userData = vi.hoisted(() => ({ path: "/tmp" }));
vi.mock("../../util/getVortexPath", () => ({ default: vi.fn(() => userData.path) }));

import { makeDeploymentMethod, makeGameHarness, makeMod } from "../../test-utils/builders";
import { test } from "../../test-utils/harnessTest";
import { makeTempDir, writeInto } from "../../test-utils/tempDir";
import type { IState } from "../../types/IState";
import { suggestStagingPath } from "../gamemode_management/util/discovery";
import { onGameModeActivated } from "./eventHandlers";
import { settingsReducer } from "./reducers/settings";
import { installPathForGame } from "./selectors";
import { ensureStagingDirectory, STAGING_DIR_TAG } from "./stagingDirectory";
import { saveActivation } from "./util/activationStore";
import { registerDeploymentMethod } from "./util/deploymentMethods";
import { moveStagingToGameDrive } from "./util/moveStagingToGameDrive";

const OTHER_DRIVE = "/dev/shm";
const twoDrives =
  process.platform === "linux" &&
  fs.existsSync(OTHER_DRIVE) &&
  fs.statSync(OTHER_DRIVE).dev !== fs.statSync(os.tmpdir()).dev;

/** Works like hard links: only if the mods are on the drive of the game */
const sameDriveMethod = makeDeploymentMethod({
  id: "same-drive",
  isSupported: (state: IState, gameId: string) => {
    const staging = installPathForGame(state, gameId);
    const game = state.settings.gameMode.discovered[gameId].path;
    return fs.existsSync(staging) && fs.statSync(staging).dev === fs.statSync(game).dev
      ? undefined
      : { description: () => "other drive" };
  },
});
registerDeploymentMethod(sameDriveMethod);

async function setup(opts: { gameOnOtherDrive?: boolean; deployed?: boolean } = {}) {
  userData.path = await makeTempDir("vortex-userdata-");
  const drive =
    opts.gameOnOtherDrive === false
      ? await makeTempDir("vortex-drive-")
      : fs.mkdtempSync(path.join(OTHER_DRIVE, "vortex-drive-"));
  onTestFinished(() => fs.rmSync(drive, { recursive: true, force: true }));
  const gamePath = path.join(drive, "common", "Skyrim");
  installPathForGame.clearCache();
  const harness = makeGameHarness(
    {
      gamePath,
      instanceId: "me",
      mods: { SkyUI: makeMod({ id: "SkyUI", installationPath: "SkyUI" }) },
    },
    [{ path: ["settings", "mods"], reducer: settingsReducer }],
  );
  fs.mkdirSync(harness.dataPath, { recursive: true });
  // as with a game managed before, for which no folder was ever chosen
  harness.setState((draft) => {
    draft.settings.mods.installPath = {};
    draft.settings.mods.installPathMode = "userData";
    draft.settings.mods.suggestInstallPathDirectory = "Vortex Mods";
  });
  const oldStaging = path.join(userData.path, "skyrimse", "mods");
  await writeInto(oldStaging, "SkyUI/interface/menu.swf");
  fs.writeFileSync(
    path.join(oldStaging, STAGING_DIR_TAG),
    JSON.stringify({ instance: "me", game: "skyrimse" }),
  );
  if (opts.deployed) {
    await saveActivation(
      "skyrimse",
      "",
      "me",
      harness.dataPath,
      oldStaging,
      [{ relPath: "menu.swf", source: "SkyUI", time: 1 }],
      "same-drive",
    );
  }
  const currentStaging = () => installPathForGame(harness.api.getState(), "skyrimse");
  return { ...harness, drive, oldStaging, currentStaging };
}

const MENU = "SkyUI/interface/menu.swf";

const sharedFolderNotWritable = () => {
  // keeps the tests from sharing /dev/shm/Vortex Mods
  const access = vi.spyOn(fs.promises, "access").mockImplementation(async (dir) => {
    if (dir === OTHER_DRIVE) {
      throw Object.assign(new Error("denied"), { code: "EACCES" });
    }
  });
  onTestFinished(() => access.mockRestore());
};

describe.skipIf(!twoDrives)("where mods are kept", () => {
  test("a new game's mods go to the drive the game is on, without any setting", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    game.setState((draft) => {
      draft.persistent.mods.skyrimse = {};
    });

    const result = await ensureStagingDirectory(game.api, undefined, "skyrimse");

    expect(fs.statSync(result).dev).toBe(fs.statSync(game.dataPath).dev);
    expect(path.relative(path.dirname(game.dataPath), result).startsWith("..")).toBe(true);
    expect(game.currentStaging()).toBe(result);
  });

  test("a game on Vortex' own drive keeps its mods with Vortex' data", async () => {
    const game = await setup({ gameOnOtherDrive: false });

    expect(await ensureStagingDirectory(game.api, undefined, "skyrimse")).toBe(game.oldStaging);
  });

  test("the folder is one we may write to, outside of the game", async () => {
    const game = await setup();

    // /dev/shm itself is writable, so it is the top of the drive we can use
    expect(await suggestStagingPath(game.api, "skyrimse")).toBe(
      path.join(OTHER_DRIVE, "Vortex Mods", "{game}"),
    );
    const access = vi.spyOn(fs.promises, "access").mockImplementation(async (dir) => {
      if (dir === OTHER_DRIVE) {
        throw Object.assign(new Error("denied"), { code: "EACCES" });
      }
    });
    onTestFinished(() => access.mockRestore());
    expect(await suggestStagingPath(game.api, "skyrimse")).toBe(
      path.join(game.drive, "Vortex Mods", "{game}"),
    );
  });
});

describe.skipIf(!twoDrives)("mods on a drive they can't be deployed from", () => {
  test("are moved to the game's drive when the game is activated", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    game.setState((draft) => {
      draft.persistent.deployment = { needToDeploy: { skyrimse: true } } as any;
      draft.settings.automation = { deploy: true } as any;
    });
    const deploy = vi.fn();
    game.api.events.on("deploy-mods", deploy);

    onGameModeActivated(game.api, [sameDriveMethod], "skyrimse");

    await vi.waitFor(() => expect(deploy).toHaveBeenCalledOnce());
    const staging = path.join(game.drive, "Vortex Mods", "skyrimse");
    expect(game.currentStaging()).toBe(staging);
    expect(fs.readFileSync(path.join(staging, MENU), "utf8")).toBe(MENU);
    expect(fs.existsSync(game.oldStaging)).toBe(false);
    expect(game.api.getState().settings.mods.activator.skyrimse).toBe("same-drive");
    expect(game.errorNotifications).toEqual([]);
  });

  test("stay where they are if files are deployed from there", async () => {
    sharedFolderNotWritable();
    const game = await setup({ deployed: true });

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBeUndefined();
    expect(fs.existsSync(path.join(game.oldStaging, MENU))).toBe(true);
  });

  test("stay where they are if the user chose the folder, unless asked", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    game.setState((draft) => {
      draft.settings.mods.installPath = { skyrimse: game.oldStaging };
    });

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBeUndefined();
    expect(await moveStagingToGameDrive(game.api, "skyrimse", { evenIfChosen: true })).toBe(
      path.join(game.drive, "Vortex Mods", "skyrimse"),
    );
  });

  test("aren't mixed with a folder that belongs to something else", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    await writeInto(path.join(game.drive, "Vortex Mods", "skyrimse"), "Other/a.esp");

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBeUndefined();
    expect(fs.existsSync(path.join(game.oldStaging, MENU))).toBe(true);
  });

  test("survive a copy that fails, and one that was interrupted", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    const staging = path.join(game.drive, "Vortex Mods", "skyrimse");
    const copyFile = vi
      .spyOn(fs.promises, "copyFile")
      .mockRejectedValueOnce(new Error("drive gone"));
    onTestFinished(() => copyFile.mockRestore());

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBeUndefined();
    expect(fs.existsSync(path.join(game.oldStaging, MENU))).toBe(true);
    expect(game.currentStaging()).toBe(game.oldStaging);
    // nothing left that takes up space
    expect(fs.existsSync(staging)).toBe(false);
    expect(fs.existsSync(`${staging}.moving`)).toBe(false);

    // half a copy from before
    await writeInto(`${staging}.moving`, "RemovedSince/half.swf");
    fs.writeFileSync(
      path.join(`${staging}.moving`, STAGING_DIR_TAG),
      JSON.stringify({ instance: "me" }),
    );
    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBe(staging);
    expect(fs.readFileSync(path.join(staging, MENU), "utf8")).toBe(MENU);
    expect(fs.existsSync(path.join(staging, "RemovedSince"))).toBe(false);
  });

  test("are moved again if the new folder was never saved", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    const staging = path.join(game.drive, "Vortex Mods", "skyrimse");
    fs.cpSync(game.oldStaging, staging, { recursive: true, preserveTimestamps: true });

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBe(staging);
    expect(fs.existsSync(game.oldStaging)).toBe(false);
  });

  test("are moved once, however often that is asked for", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    const files = Array.from({ length: 200 }, (_, idx) => `SkyUI/d${idx % 7}/f${idx}.txt`);
    for (const file of files) {
      await writeInto(game.oldStaging, file);
    }
    const staging = path.join(game.drive, "Vortex Mods", "skyrimse");

    const first = moveStagingToGameDrive(game.api, "skyrimse");
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = moveStagingToGameDrive(game.api, "skyrimse", { evenIfChosen: true });

    expect(await Promise.all([first, second])).toEqual([staging, staging]);
    expect(files.filter((file) => !fs.existsSync(path.join(staging, file)))).toEqual([]);
  });

  test("include what was added or changed during the copy", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    const { copyFile } = fs.promises;
    const spy = vi.spyOn(fs.promises, "copyFile").mockImplementationOnce(async (...args) => {
      await copyFile(...args);
      await writeInto(game.oldStaging, "SkyUI/added.txt");
      await writeInto(game.oldStaging, "NewMod/new.txt");
      fs.writeFileSync(path.join(game.oldStaging, MENU), "edited meanwhile");
    });
    onTestFinished(() => spy.mockRestore());

    const staging = await moveStagingToGameDrive(game.api, "skyrimse");

    expect(fs.readFileSync(path.join(staging, MENU), "utf8")).toBe("edited meanwhile");
    expect(fs.existsSync(path.join(staging, "SkyUI/added.txt"))).toBe(true);
    expect(fs.existsSync(path.join(staging, "NewMod/new.txt"))).toBe(true);
  });

  test("leave behind what is added or changed after the copy", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    await writeInto(game.oldStaging, "AAA/first.txt");
    const { unlink } = fs.promises;
    let edited: string | undefined;
    const spy = vi.spyOn(fs.promises, "unlink").mockImplementation(async (file) => {
      // while the first file of the old folder is being removed
      if (edited === undefined && String(file).startsWith(game.oldStaging)) {
        edited = [MENU, "AAA/first.txt"]
          .map((name) => path.join(game.oldStaging, name))
          .find((name) => name !== file);
        await writeInto(game.oldStaging, "Late/late.txt");
        fs.writeFileSync(edited, "late edit");
      }
      await unlink(file);
    });
    onTestFinished(() => spy.mockRestore());

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBeDefined();
    expect(fs.existsSync(path.join(game.oldStaging, "Late/late.txt"))).toBe(true);
    expect(fs.readFileSync(edited, "utf8")).toBe("late edit");
  });

  test("stay in a chosen folder that is already on the game's drive", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    const chosen = path.join(game.drive, "MyMods");
    await writeInto(chosen, MENU);
    game.setState((draft) => {
      draft.settings.mods.installPath = { skyrimse: chosen };
    });

    expect(
      await moveStagingToGameDrive(game.api, "skyrimse", { evenIfChosen: true }),
    ).toBeUndefined();
    expect(fs.existsSync(path.join(chosen, MENU))).toBe(true);
  });

  test("stay if only the backup in the mod folder tells they are deployed", async () => {
    sharedFolderNotWritable();
    const game = await setup({ deployed: true });
    fs.rmSync(path.join(game.dataPath, "vortex.deployment.json"));

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBeUndefined();
  });

  test("stay if they link to something by a path that wouldn't lead there any more", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    fs.symlinkSync("../../elsewhere", path.join(game.oldStaging, "Linked"));

    expect(await moveStagingToGameDrive(game.api, "skyrimse")).toBeUndefined();
    expect(fs.existsSync(path.join(game.oldStaging, MENU))).toBe(true);
  });

  test("keep the folder the user chose when the game is managed again", async () => {
    sharedFolderNotWritable();
    const game = await setup();
    const chosen = path.join(game.drive, "MyMods");
    fs.mkdirSync(chosen);
    game.setState((draft) => {
      draft.settings.mods.installPath = { skyrimse: chosen };
      draft.persistent.mods.skyrimse = {};
    });
    fs.writeFileSync(path.join(chosen, STAGING_DIR_TAG), JSON.stringify({ instance: "me" }));

    expect(await ensureStagingDirectory(game.api, undefined, "skyrimse")).toBe(chosen);
  });
});
