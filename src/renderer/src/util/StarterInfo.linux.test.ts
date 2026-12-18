import { mkdir, symlink } from "node:fs/promises";
import * as path from "node:path";

import { describe, expect, it, onTestFinished, vi } from "vitest";

import { makeTempDir } from "../test-utils/tempDir";
import type { IExtensionApi } from "../types/IExtensionContext";
import type { ISteamEntry } from "./Steam";
import type * as StoreLookup from "./storeLookup";

const store = vi.hoisted(() => ({ games: [] as unknown[] }));
vi.mock("./storeLookup", async (importOriginal) => ({
  ...(await importOriginal<typeof StoreLookup>()),
  getGameStore: () => ({ allGames: () => Promise.resolve(store.games) }),
}));

import type { ILauncherInstall } from "./linux/launcherInstall";
import { reloadLauncherLibrary } from "./linux/launcherLibrary";
import { findLauncherStart, type IStarterInfo, shouldRunWithProton } from "./StarterInfo";

const library = vi.hoisted(() => ({ installs: [] as unknown[] }));
vi.mock("./linux/heroic", () => ({ readHeroicLibrary: () => library.installs }));
vi.mock("./linux/lutris", () => ({ readLutrisLibrary: () => [] }));

async function arrange() {
  const root = await makeTempDir("starter-");
  const common = path.join(root, "library", "steamapps", "common");
  const gamePath = path.join(common, "Skyrim Special Edition");
  const vrPath = path.join(common, "Skyrim Special Edition VR");
  await mkdir(gamePath, { recursive: true });
  await mkdir(vrPath);
  const skyrim = { appid: "489830", gamePath } as ISteamEntry;
  store.games = [skyrim, { appid: "611670", gamePath: vrPath }];
  const run = (exePath: string, discovered = gamePath) =>
    shouldRunWithProton(
      {
        gameId: "skyrimse",
        store: "steam",
        exePath,
        workingDirectory: path.dirname(exePath),
      } as IStarterInfo,
      {
        getState: () => ({
          settings: { gameMode: { discovered: { skyrimse: { path: discovered } } } },
        }),
      } as unknown as IExtensionApi,
    );
  return { root, gamePath, vrPath, skyrim, run };
}

describe.skipIf(process.platform === "win32")("shouldRunWithProton", () => {
  it("runs a tool inside the game folder in the game's prefix", async () => {
    const { gamePath, skyrim, run } = await arrange();
    expect(await run(path.join(gamePath, "skse64_loader.exe"))).toBe(skyrim);
  });

  it("runs a tool kept outside the game folder in the game's prefix", async () => {
    const { root, skyrim, run } = await arrange();
    expect(await run(path.join(root, "Tools", "xEdit", "SSEEdit.exe"))).toBe(skyrim);
  });

  it("recognises the game through a symlinked library", async () => {
    const { root, skyrim, run } = await arrange();
    await symlink(path.join(root, "library"), path.join(root, "link"));
    const linked = path.join(root, "link", "steamapps", "common", "Skyrim Special Edition");
    expect(await run(path.join(linked, "skse64_loader.exe"), linked)).toBe(skyrim);
  });

  it("does not mistake a folder sharing the name's beginning", async () => {
    const { vrPath, run } = await arrange();
    const entry = await run(path.join(vrPath, "SkyrimVR.exe"), vrPath);
    expect(entry?.appid).toBe("611670");
  });

  it("leaves native programs alone", async () => {
    const { gamePath, run } = await arrange();
    expect(await run(path.join(gamePath, "tool.sh"))).toBeUndefined();
  });
});

describe.skipIf(process.platform === "win32")("findLauncherStart", () => {
  const install: ILauncherInstall = {
    launcher: "heroic",
    store: "gog",
    appid: "1",
    name: "Skyrim",
    gamePath: "/games/Skyrim",
    windows: true,
    prefixPath: "/prefix/pfx",
    runner: { type: "wine", bin: "/usr/bin/wine" },
    launchUrl: "heroic://launch/gog/1",
  };
  const start = (exePath: string, isGame: boolean, installs = [install]) => {
    library.installs = installs;
    reloadLauncherLibrary();
    onTestFinished(() => {
      library.installs = [];
      reloadLauncherLibrary();
    });
    return findLauncherStart(
      { gameId: "skyrimse", exePath, isGame, commandLine: ["-a"], environment: {} } as IStarterInfo,
      {
        getState: () => ({
          settings: { gameMode: { discovered: { skyrimse: { path: "/games/Skyrim" } } } },
        }),
      } as unknown as IExtensionApi,
    );
  };

  it("starts the game through its launcher", () => {
    expect(start("/games/Skyrim/SkyrimSE.exe", true)).toEqual({
      executable: "xdg-open",
      args: ["heroic://launch/gog/1"],
      env: {},
    });
  });

  it("starts a tool in the game's prefix, wherever the tool is", () => {
    const expected = { executable: "/usr/bin/wine", env: { WINEPREFIX: "/prefix/pfx" } };
    expect(start("/games/Skyrim/skse64_loader.exe", false)).toEqual({
      ...expected,
      args: ["/games/Skyrim/skse64_loader.exe", "-a"],
    });
    expect(start("/tools/SSEEdit.exe", false)).toEqual({
      ...expected,
      args: ["/tools/SSEEdit.exe", "-a"],
    });
  });

  it("starts a game that only lies in the prefix directly", () => {
    const client = { ...install, gamePath: "/prefix/pfx/drive_c/EA", prefixPath: "/prefix/pfx" };
    const exePath = "/prefix/pfx/drive_c/Sims/TS4.exe";
    expect(start(exePath, true, [client])).toMatchObject({ args: [exePath, "-a"] });
  });

  it("leaves Linux tools and other games alone", () => {
    expect(start("/games/Skyrim/tool.sh", false)).toBeUndefined();
    expect(start("/games/Skyrim/SkyrimSE.exe", true, [])).toBeUndefined();
  });
});
