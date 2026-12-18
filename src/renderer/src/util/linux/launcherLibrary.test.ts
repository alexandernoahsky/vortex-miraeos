import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { ApplicationData } from "../../applicationData";
import { getGamePath, initGamePaths, isGamePrefixMissing, toGameFolder } from "./gamePaths";
import type { ILauncherInstall } from "./launcherInstall";
import { buildLauncherCommand, findLauncherMatch, reloadLauncherLibrary } from "./launcherLibrary";
import { LauncherStore } from "./LauncherStore";
import { withLinuxRegistry } from "./registry";

const library = vi.hoisted(() => ({ installs: [] as any[] }));
vi.mock("./heroic", () => ({ readHeroicLibrary: () => library.installs }));
vi.mock("./lutris", () => ({ readLutrisLibrary: () => [] }));

describe.skipIf(process.platform === "win32")("games from other launchers", () => {
  let root: string;
  let prefixPath: string;
  let game: ILauncherInstall;

  const folder = (...parts: string[]) => {
    const result = path.join(root, ...parts);
    mkdirSync(result, { recursive: true });
    return result;
  };
  const registryFile = (name: string, content: string) =>
    writeFileSync(path.join(prefixPath, name), `WINE REGISTRY Version 2\n\n${content}`);

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "vortex-launcher-"));
    prefixPath = folder("prefix", "pfx");
    folder("prefix", "pfx", "drive_c", "users", "steamuser");
    game = {
      launcher: "heroic",
      store: "gog",
      appid: "1711230643",
      name: "Skyrim",
      gamePath: folder("Games", "Skyrim"),
      windows: true,
      prefixPath,
      runner: { type: "proton", bin: "/proton/proton" },
      launchUrl: "heroic://launch/gog/1711230643",
    };
    library.installs = [game];
    reloadLauncherLibrary();
    initGamePaths(() => ({ path: game.gamePath, executable: "SkyrimSE.exe" }));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
    initGamePaths(() => undefined);
    library.installs = [];
    reloadLauncherLibrary();
  });

  it("uses the launcher's prefix for the game's folders once it is set up", () => {
    expect(isGamePrefixMissing("skyrimse")).toBe(true);
    registryFile("system.reg", "");

    expect(isGamePrefixMissing("skyrimse")).toBe(false);
    expect(getGamePath("skyrimse", "documents")).toBe(
      path.join(prefixPath, "drive_c", "users", "steamuser", "Documents"),
    );
  });

  it("uses the login name's folder where Wine made one", () => {
    rmSync(path.join(prefixPath, "drive_c", "users", "steamuser"), { recursive: true });
    folder("prefix", "pfx", "drive_c", "users", "Public");
    folder("prefix", "pfx", "drive_c", "users", "somebody");

    expect(getGamePath("skyrimse", "appData")).toBe(
      path.join(prefixPath, "drive_c", "users", "somebody", "AppData", "Roaming"),
    );
  });

  it("matches a game by its folder or by lying in a known prefix", () => {
    const inPrefix = folder("prefix", "pfx", "drive_c", "EA Games", "Sims");

    expect(findLauncherMatch(path.join(game.gamePath, "Data"))).toEqual({
      install: game,
      isGame: true,
    });
    expect(findLauncherMatch(inPrefix)).toEqual({ install: game, isGame: false });
    expect(findLauncherMatch(`${game.gamePath} 2`)).toBeUndefined();
  });

  it("is a store for one kind of game only", async () => {
    library.installs = [game, { ...game, store: "epic", appid: "Calluna" }];
    const store = new LauncherStore("gog", "GOG", 15);
    await store.reloadGames();

    expect(store.snapshot()).toEqual({
      isInstalled: true,
      entries: [
        { gameStoreId: "gog", appid: "1711230643", name: "Skyrim", gamePath: game.gamePath },
      ],
    });
    await expect(store.findByAppId(["5", "1711230643"])).resolves.toMatchObject({ name: "Skyrim" });
    await expect(store.findByName("Sky.*")).resolves.toMatchObject({ name: "Skyrim" });
    await expect(store.findByAppId("Calluna")).rejects.toThrow("Game entry not found");
    await expect(store.identifyGame(game.gamePath, async () => false)).resolves.toBe(true);
    await expect(store.identifyGame("/elsewhere", async () => false)).resolves.toBe(false);
  });

  it("starts a game by id or folder, asking about deployment first", async () => {
    const runExecutable = vi.fn(() => Promise.resolve());
    const store = new LauncherStore("gog", "GOG", 15);
    const api = { runExecutable } as any;

    await store.launchGame("1711230643", api);
    await store.launchGame({ appId: "1711230643" }, api);
    await store.launchGame(path.join(game.gamePath, "bin"), api);

    expect(runExecutable.mock.calls).toEqual(
      Array(3).fill(["xdg-open", [game.launchUrl], { cwd: game.gamePath, suggestDeploy: true }]),
    );
    await expect(store.launchGame("5", api)).rejects.toThrow("Game entry not found");
  });

  it("builds the command for a tool with the game's own runner and prefix", () => {
    expect(buildLauncherCommand(game, "/g/skse.exe", ["-x"], { A: "1" })).toEqual({
      executable: "/proton/proton",
      args: ["run", "/g/skse.exe", "-x"],
      env: expect.objectContaining({
        A: "1",
        STEAM_COMPAT_DATA_PATH: path.dirname(prefixPath),
        WINEPREFIX: prefixPath,
      }),
    });
    const wine: ILauncherInstall = { ...game, runner: { type: "wine", bin: "/usr/bin/wine" } };
    expect(buildLauncherCommand(wine, "/g/skse.exe", [], {})).toEqual({
      executable: "/usr/bin/wine",
      args: ["/g/skse.exe"],
      env: { WINEPREFIX: prefixPath },
    });
  });

  describe("registry", () => {
    const read = (key: string, name: string, hive = "HKEY_LOCAL_MACHINE") =>
      withLinuxRegistry({}, () => []).RegGetValue(hive, key, name).value;

    it("answers GOG's entries from the library", () => {
      expect(read("SOFTWARE\\WOW6432Node\\GOG.com\\Games\\1711230643", "PATH")).toBe(game.gamePath);
    });

    it("reads a game's own entry from the prefix and translates the folder", () => {
      const sims = folder("prefix", "pfx", "drive_c", "Program Files", "EA Games", "The Sims 4");
      registryFile(
        "system.reg",
        "[Software\\\\Wow6432Node\\\\Maxis\\\\The Sims 4] 1700000000\n#time=1d9\n" +
          '"Install Dir"="C:\\\\Program Files\\\\EA Games\\\\the sims 4\\\\"\n"Locale"="de_DE"\n\n' +
          '[Software\\\\Other] 1\n"Install Dir"="C:\\\\wrong"\n',
      );

      expect(read("Software\\Maxis\\The Sims 4", "Install Dir")).toBe(sims);
      expect(read("SOFTWARE\\Wow6432Node\\maxis\\the sims 4", "locale")).toBe("de_DE");
      expect(() => read("Software\\Maxis\\The Sims 4", "Version")).toThrow(/not found/);
    });

    it("follows other drives and reads the user's hive", () => {
      const library2 = folder("library2", "Game");
      folder("prefix", "pfx", "dosdevices");
      symlinkSync(path.join(root, "library2"), path.join(prefixPath, "dosdevices", "d:"));
      registryFile("user.reg", '[Software\\\\SureAI\\\\Enderal] 1\n"Install_Path"="D:\\\\Game"\n');

      expect(read("Software\\SureAI\\Enderal", "Install_Path", "HKEY_CURRENT_USER")).toBe(library2);
    });

    it("ignores the entry of a game that is gone", () => {
      registryFile("system.reg", '[Software\\\\Gone] 1\n"Path"="C:\\\\Gone"\n');

      expect(() => read("Software\\Gone", "Path")).toThrow(/not found/);
    });
  });

  it("recognizes a game through a symlink", () => {
    symlinkSync(path.join(root, "Games"), path.join(root, "link"));

    expect(findLauncherMatch(path.join(root, "link", "Skyrim"))?.install).toBe(game);
    expect(findLauncherMatch(path.join(root, "link", "Skyrim", "new", "folder"))?.isGame).toBe(
      true,
    );
  });

  it("knows the prefix of a game registered there but installed on another drive", () => {
    const sims = folder("ssd", "The Sims 4");
    folder("prefix", "pfx", "dosdevices");
    symlinkSync("/", path.join(prefixPath, "dosdevices", "z:"));
    const windowsPath = `Z:${sims.replaceAll("/", "\\\\")}`;
    registryFile("system.reg", `[Software\\\\Maxis] 1\n"Install Dir"="${windowsPath}"\n`);

    expect(findLauncherMatch(sims)).toEqual({ install: game, isGame: false });
    expect(findLauncherMatch(path.join(root, "ssd"))).toBeUndefined();
    initGamePaths(() => ({ path: sims, executable: "TS4.exe" }));
    expect(getGamePath("thesims4", "documents")).toContain(prefixPath);
  });

  it("prefers the login name among several users, and leaves the whole prefix alone", () => {
    rmSync(path.join(prefixPath, "drive_c", "users", "steamuser"), { recursive: true });
    folder("prefix", "pfx", "drive_c", "users", "AAA");
    folder("prefix", "pfx", "drive_c", "users", userInfo().username);

    expect(getGamePath("skyrimse", "documents")).toContain(
      path.join("users", userInfo().username, "Documents"),
    );
    const paths = vi.spyOn(ApplicationData, "instance", "get").mockReturnValue({
      paths: { ...ApplicationData.instance.paths, documents: root },
    } as any);
    onTestFinished(() => paths.mockRestore());
    const shared = path.join(prefixPath, "drive_c", "ProgramData", "M");
    expect(toGameFolder("skyrimse", shared)).toBe(shared);
  });

  it("refuses to run a tool without a usable runner", () => {
    expect(() =>
      buildLauncherCommand({ ...game, runner: undefined }, "/g/skse.exe", [], {}),
    ).toThrow(/Skyrim/);
  });
});
