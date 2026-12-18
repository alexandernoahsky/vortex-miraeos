import { mkdir, mkdtemp, rm, writeFile, stat } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import type { IGame } from "../../../types/IGame";
import getVortexPath from "../../../util/getVortexPath";
import { initGamePaths } from "../../../util/linux/gamePaths";
import { assertToolDir, quickDiscovery } from "./discovery";
import { getModType, registerModType } from "./modTypeExtensions";
import { adaptGame, verifyRequiredFiles } from "./nativeGame";

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** Fallout 3 GOTY as Steam installs it; the extension spells these names in lower case */
async function makeFallout3() {
  const gamePath = await mkdtemp(path.join(os.tmpdir(), "vortex-game-"));
  tempDirs.push(gamePath);
  await mkdir(path.join(gamePath, "Data"));
  for (const file of ["Fallout3.exe", "Data/Fallout3.esm", "FOSE_loader.exe"]) {
    await writeFile(path.join(gamePath, file), "");
  }
  return gamePath;
}

const makeGame = (gamePath: string, overrides: Partial<IGame> = {}): IGame =>
  adaptGame({
    id: "fallout3",
    name: "Fallout 3",
    queryPath: () => gamePath,
    queryModPath: () => "data",
    executable: () => "fallout3.exe",
    requiredFiles: ["data/fallout3.esm"],
    supportedTools: [
      {
        id: "fose",
        name: "FOSE",
        relative: true,
        executable: () => "fose_loader.exe",
        requiredFiles: ["fose_loader.exe", "data/fallout3.esm"],
      },
    ],
    ...overrides,
  } as unknown as IGame);

describe.skipIf(process.platform === "win32")(
  "games whose extension spells names differently",
  () => {
    it("accepts a required file spelled differently on disk", async () => {
      const gamePath = await makeFallout3();
      const game = makeGame(gamePath);

      await expect(verifyRequiredFiles(game.requiredFiles, gamePath)).resolves.toBeUndefined();
      await expect(Promise.resolve(assertToolDir(game, gamePath))).resolves.toBe(gamePath);
    });

    it("still rejects a game whose file is missing", async () => {
      const gamePath = await makeFallout3();

      await expect(verifyRequiredFiles(["Data/Oblivion.esm"], gamePath)).rejects.toMatchObject({
        code: "ENOENT",
      });
    });

    it("reports the program as spelled on disk", async () => {
      const gamePath = await makeFallout3();
      const game = makeGame(gamePath);

      expect(game.executable(gamePath)).toBe("Fallout3.exe");
      expect(game.executable()).toBe("fallout3.exe");
    });

    it("discovers the game and its tools with their real names", async () => {
      const gamePath = await makeFallout3();
      const onGame = vi.fn();
      const onTool = vi.fn();

      await quickDiscovery([makeGame(gamePath)], {}, onGame, onTool);

      expect(onGame).toHaveBeenCalledWith(
        "fallout3",
        expect.objectContaining({ path: gamePath, executable: "Fallout3.exe" }),
      );
      await vi.waitFor(() =>
        expect(onTool).toHaveBeenCalledWith(
          "fallout3",
          expect.objectContaining({ id: "fose", path: path.join(gamePath, "FOSE_loader.exe") }),
        ),
      );
    });

    it("uses the mod folder that exists", async () => {
      const gamePath = await makeFallout3();

      expect(makeGame(gamePath).queryModPath(gamePath)).toBe("Data");
      const absolute = makeGame(gamePath, {
        queryModPath: (base) => path.join(base, "data", "Mods"),
      });
      expect(absolute.queryModPath(gamePath)).toBe(path.join(gamePath, "Data", "Mods"));
      const backslashes = makeGame(gamePath, { queryModPath: () => "data\\Mods" });
      expect(backslashes.queryModPath(gamePath)).toBe(path.join("Data", "Mods"));
    });

    it("leaves a mod folder that doesn't exist as the extension named it", async () => {
      const gamePath = await makeFallout3();

      expect(makeGame(gamePath, { queryModPath: () => "Mods" }).queryModPath(gamePath)).toBe(
        "Mods",
      );
      expect(makeGame(gamePath, { queryModPath: () => "." }).queryModPath(gamePath)).toBe(".");
    });

    it("keeps methods of class based games bound", async () => {
      const gamePath = await makeFallout3();
      class Game {
        public id = "fallout3";
        private exe = "fallout3.exe";
        public executable() {
          return this.exe;
        }
        public queryModPath() {
          return this.id;
        }
      }
      const game = adaptGame(new Game() as unknown as IGame);
      expect(game.executable(gamePath)).toBe("Fallout3.exe");
      expect(game.queryModPath(gamePath)).toBe("fallout3");
    });
  },
);

describe.skipIf(process.platform === "win32")("mod type folders", () => {
  it("use the folder that exists", async () => {
    const gamePath = await makeFallout3();
    registerModType(
      "case-test",
      10,
      () => true,
      () => path.join(gamePath, "data", "Plugins"),
      vi.fn(),
    );

    expect(getModType("case-test").getPath({} as IGame)).toBe(
      path.join(gamePath, "Data", "Plugins"),
    );
  });
});

describe.skipIf(process.platform === "win32")("a game Proton hasn't set up yet", () => {
  it("asks for a first start instead of creating the folders itself", async () => {
    const steamApps = path.join(await makeFallout3(), "steamapps");
    const gamePath = path.join(steamApps, "common", "Game");
    await mkdir(gamePath, { recursive: true });
    await writeFile(path.join(gamePath, "Game.exe"), "");
    await writeFile(
      path.join(steamApps, "appmanifest_1000.acf"),
      '"AppState"\n{\n"installdir" "Game"\n}\n',
    );
    initGamePaths(() => ({ path: gamePath, executable: "Game.exe" }));
    onTestFinished(() => initGamePaths(() => undefined));
    const setup = vi.fn();
    const inDocuments = adaptGame({
      id: "g",
      queryModPath: () => path.join(getVortexPath("documents"), "Mods"),
      executable: () => "Game.exe",
      setup,
    } as unknown as IGame);

    await expect(Promise.resolve(inDocuments.setup({ path: gamePath }))).rejects.toThrow(
      /Start the game once/,
    );
    expect(setup).not.toHaveBeenCalled();

    const inGame = adaptGame({
      id: "g",
      queryModPath: () => "Mods",
      executable: () => "Game.exe",
      setup,
    } as unknown as IGame);
    await inGame.setup({ path: gamePath });
    expect(setup).toHaveBeenCalledOnce();
  });

  it("creates the mod folder in the prefix if the extension made it elsewhere", async () => {
    const steamApps = path.join(await makeFallout3(), "steamapps");
    const gamePath = path.join(steamApps, "common", "Game");
    const prefix = path.join(steamApps, "compatdata", "1000", "pfx");
    await mkdir(gamePath, { recursive: true });
    await mkdir(prefix, { recursive: true });
    await writeFile(path.join(prefix, "system.reg"), "");
    await writeFile(path.join(gamePath, "Game.exe"), "");
    await writeFile(
      path.join(steamApps, "appmanifest_1000.acf"),
      '"AppState"\n{\n"installdir" "Game"\n}\n',
    );
    initGamePaths(() => ({ path: gamePath, executable: "Game.exe" }));
    onTestFinished(() => initGamePaths(() => undefined));
    const game = adaptGame({
      id: "g",
      queryModPath: () => path.join(getVortexPath("documents"), "G", "Mods"),
      executable: () => "Game.exe",
      setup: () => Promise.resolve(),
    } as unknown as IGame);

    await game.setup({ path: gamePath });

    const modPath = path.join(prefix, "drive_c", "users", "steamuser", "Documents", "G", "Mods");
    expect(game.queryModPath(gamePath)).toBe(modPath);
    expect((await stat(modPath)).isDirectory()).toBe(true);
  });
});
