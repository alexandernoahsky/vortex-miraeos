import * as nodeFs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { entryPoints, type ILoadedGames, loadBundledGames } from "../../../test-utils/bundledGames";
import { initGamePaths } from "../../../util/linux/gamePaths";
import { adaptGame, verifyRequiredFiles } from "./nativeGame";

/**
 * Gives every bundled game a game folder in which all names are spelled in another case than the
 * extension uses. Only registration is exercised.
 */
let discovered: Record<string, { path: string }> = {};
const storeHelper = {
  findByAppId: (appId: string) => Promise.resolve({ gamePath: `/steam/${appId}` }),
};

const swapCase = (input: string) =>
  input.replace(/[a-z]/gi, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()));

describe.skipIf(process.platform === "win32" || entryPoints.length === 0)("bundled games", () => {
  let root: string;
  let loaded: ILoadedGames;
  beforeAll(() => {
    root = nodeFs.mkdtempSync(path.join(os.tmpdir(), "vortex-bundled-"));
    loaded = loadBundledGames({ discovered: () => discovered, storeHelper });
  });
  afterAll(() => nodeFs.rmSync(root, { recursive: true, force: true }));

  it("all load", () => {
    expect(loaded.failures).toEqual([]);
    const registered = new Set([...loaded.games.map(({ file }) => file), ...loaded.placeholders]);
    const names = entryPoints.map((file) => path.basename(path.dirname(path.dirname(file))));
    // only registers itself on Windows
    expect(names.filter((name) => !registered.has(name))).toEqual([
      "game-microsoftflightsimulator",
    ]);
  });

  it("are all recognized when their files are spelled differently", async () => {
    const problems: string[] = [];
    for (const [index, { file, game }] of loaded.games.entries()) {
      const gamePath = path.join(root, `${index}`);
      const required = (game.requiredFiles ?? []).filter((name) => typeof name === "string");
      const program = typeof game.executable === "function" ? game.executable() : undefined;
      const modPath = path.join(gamePath, swapCase("ModFolder"));
      nodeFs.mkdirSync(modPath, { recursive: true });
      const names = typeof program === "string" ? [...required, program] : required;
      const onDisk = new Set<string>();
      // longest first, as some games list a folder as well as files in it
      for (const name of names.toSorted((a, b) => b.length - a.length)) {
        const relPath = swapCase(path.normalize(name.replace(/\\/g, "/")));
        // two spellings of one file can't exist side by side on Windows either
        if (![...onDisk].some((other) => `${other}/`.startsWith(`${relPath.toLowerCase()}/`))) {
          onDisk.add(relPath.toLowerCase());
          nodeFs.mkdirSync(path.join(gamePath, path.dirname(relPath)), { recursive: true });
          nodeFs.writeFileSync(path.join(gamePath, relPath), "");
        }
      }

      const adapted = adaptGame(game);
      try {
        await verifyRequiredFiles(required, gamePath);
        if (typeof program === "string") {
          const found = adapted.executable(gamePath);
          if (!nodeFs.existsSync(path.join(gamePath, found))) {
            problems.push(`${file} (${game.id}): program ${found} not found`);
          }
        }
      } catch (err) {
        problems.push(`${file} (${game.id}): ${(err as Error).message}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("keep their mods in the game folder or the game's own Proton folders", () => {
    const problems: string[] = [];
    for (const [index, { file, game }] of loaded.games.entries()) {
      const steamApps = path.join(root, `library${index}`, "steamapps");
      const gamePath = path.join(steamApps, "common", "Game");
      const prefix = path.join(steamApps, "compatdata", "1000", "pfx");
      nodeFs.mkdirSync(gamePath, { recursive: true });
      nodeFs.mkdirSync(prefix, { recursive: true });
      nodeFs.writeFileSync(path.join(prefix, "system.reg"), "");
      nodeFs.writeFileSync(
        path.join(steamApps, "appmanifest_1000.acf"),
        '"AppState"\n{\n"installdir" "Game"\n}\n',
      );
      initGamePaths((id) =>
        id === String(game.id) ? { path: gamePath, executable: "Game.exe" } : undefined,
      );
      discovered = { [String(game.id)]: { path: gamePath } };

      let modPath: unknown;
      try {
        modPath = adaptGame(game).queryModPath(gamePath);
      } catch (err) {
        problems.push(`${file} (${game.id}): ${(err as Error).message}`);
        continue;
      }
      if (typeof modPath !== "string") {
        problems.push(`${file} (${game.id}): no mod path`);
        continue;
      }
      const full = path.resolve(gamePath, modPath);
      if (!full.startsWith(gamePath) && !full.startsWith(prefix)) {
        problems.push(`${file} (${game.id}): ${full}`);
      }
    }
    initGamePaths(() => undefined);
    expect(problems).toEqual([]);
  });

  // program names as listed in Steam's launch options
  it.each([
    ["7daystodie", "7DaysToDie.sh", "7DaysToDie.exe"],
    ["battletech", "BattleTech", "BattleTech.exe"],
    ["darkestdungeon", "_linux/darkest.bin.x86_64", "_windows/win64/Darkest.exe"],
    ["factorio", "bin/x64/factorio", "bin/x64/Factorio.exe"],
    ["grimrock", "Grimrock.bin.x86", "grimrock.exe"],
    ["kerbalspaceprogram", "KSP.x86_64", "KSP_x64.exe"],
    ["oni", "OxygenNotIncluded", "OxygenNotIncluded.exe"],
    ["pillarsofeternity2", "PillarsOfEternityII", "PillarsOfEternityII.exe"],
    ["prisonarchitect", "PrisonArchitect", "Prison Architect64.exe"],
    ["rimworld", "RimWorldLinux", "RimWorldWin64.exe"],
    ["starbound", "linux/run-client.sh", "win64/starbound.exe"],
    ["stardewvalley", "StardewValley", "Stardew Valley.exe"],
    ["teamfortress2", "tf.sh", "tf_win64.exe"],
    ["torchlight2", "ModLauncher.bin.x86_64", "ModLauncher.exe"],
    ["warthunder", "linux64/aces", "win64/aces.exe"],
    ["witcher2", "launcher", "bin/witcher2.exe"],
    ["x4foundations", "testandlaunch", "X4.exe"],
  ])("%s starts the edition that is installed", async (name, linuxProgram, windowsProgram) => {
    const entry = loaded.games.find(({ file }) => file === `game-${name}`);
    const game = adaptGame(entry.game);
    const isProgram = (file: string) => /\.(exe|sh)$|\.bin\.|launcher$|^[^./]+$/i.test(file);
    const content = (game.requiredFiles ?? []).filter((file) => !isProgram(file));

    for (const program of [linuxProgram, windowsProgram]) {
      const gamePath = nodeFs.mkdtempSync(path.join(root, `${name}-`));
      for (const file of [...content, program]) {
        nodeFs.mkdirSync(path.join(gamePath, path.dirname(file)), { recursive: true });
        nodeFs.writeFileSync(path.join(gamePath, file), "");
      }

      expect(path.normalize(game.executable(gamePath))).toBe(program);
      await expect(
        verifyRequiredFiles(
          [...(game.requiredFiles ?? []), linuxProgram, windowsProgram],
          gamePath,
        ),
      ).resolves.toBe(undefined);
      await expect(
        verifyRequiredFiles([linuxProgram], nodeFs.mkdtempSync(path.join(root, "empty-"))),
      ).rejects.toThrow(/ENOENT/);
    }
  });

  it.each([
    ["sims4", "1222670"],
    ["worldoftanks", "1407200"],
  ])("finds %s in the Steam library", async (name, appId) => {
    const { game } = loaded.games.find(({ file }) => file === `game-${name}`);

    await expect(Promise.resolve(game.queryPath())).resolves.toBe(`/steam/${appId}`);
  });
});
