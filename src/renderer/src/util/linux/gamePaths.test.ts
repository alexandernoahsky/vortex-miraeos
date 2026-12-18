import { mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { ApplicationData } from "../../applicationData";
import { makeTempDir } from "../../test-utils/tempDir";
import getVortexPath from "../getVortexPath";
import {
  assignGameToExtension,
  getExtensionPath,
  getGamePath,
  initGamePaths,
  isGamePrefixMissing,
  toGameFolder,
  withGame,
} from "./gamePaths";

const SKYRIM_SE = "489830";

async function makeLibrary(options: { prefix: boolean; appId?: string; executable?: string }) {
  const steamApps = path.join(await makeTempDir("library-"), "steamapps");
  const appId = options.appId ?? SKYRIM_SE;
  const gamePath = path.join(steamApps, "common", "Skyrim Special Edition");
  await mkdir(gamePath, { recursive: true });
  await writeFile(path.join(gamePath, options.executable ?? "SkyrimSE.exe"), "");
  await writeFile(
    path.join(steamApps, `appmanifest_${appId}.acf`),
    `"AppState"\n{\n\t"appid"\t\t"${appId}"\n\t"installdir"\t\t"Skyrim Special Edition"\n}\n`,
  );
  // another game in the same library, whose prefix must never be picked
  await writeFile(
    path.join(steamApps, "appmanifest_22370.acf"),
    '"AppState"\n{\n\t"appid"\t\t"22370"\n\t"installdir"\t\t"Fallout 3 goty"\n}\n',
  );
  const pfx = path.join(steamApps, "compatdata", appId, "pfx");
  if (options.prefix) {
    await mkdir(path.join(pfx, "drive_c", "users", "steamuser"), { recursive: true });
    await writeFile(path.join(pfx, "system.reg"), "");
  }
  return { gamePath, user: path.join(pfx, "drive_c", "users", "steamuser") };
}

const discover = (games: Record<string, { path?: string; executable?: string }>) =>
  initGamePaths((gameId) => games[gameId]);

afterEach(() => {
  initGamePaths(() => undefined);
});

describe.skipIf(process.platform === "win32")("getGamePath", () => {
  it("points into the game's Proton prefix", async () => {
    const { gamePath, user } = await makeLibrary({ prefix: true });
    discover({ skyrimse: { path: gamePath, executable: "SkyrimSE.exe" } });

    expect(getGamePath("skyrimse", "documents")).toBe(path.join(user, "Documents"));
    expect(getGamePath("skyrimse", "localAppData")).toBe(path.join(user, "AppData", "Local"));
    expect(getGamePath("skyrimse", "appData")).toBe(path.join(user, "AppData", "Roaming"));
    expect(isGamePrefixMissing("skyrimse")).toBe(false);
  });

  it("doesn't take folders made by something else for a prefix", async () => {
    const { gamePath, user } = await makeLibrary({ prefix: false });
    await mkdir(path.join(user, "AppData", "Local"), { recursive: true });
    discover({ skyrimse: { path: gamePath, executable: "SkyrimSE.exe" } });

    expect(isGamePrefixMissing("skyrimse")).toBe(true);
  });

  it("uses the library the game is in", async () => {
    const first = await makeLibrary({ prefix: true });
    const second = await makeLibrary({ prefix: true });
    discover({ skyrimse: { path: second.gamePath, executable: "SkyrimSE.exe" } });

    expect(getGamePath("skyrimse", "documents")).toBe(path.join(second.user, "Documents"));
    expect(getGamePath("skyrimse", "documents")).not.toContain(first.user);
  });

  it("follows a game that was moved to another library", async () => {
    const first = await makeLibrary({ prefix: true });
    const second = await makeLibrary({ prefix: true });
    discover({ skyrimse: { path: first.gamePath, executable: "SkyrimSE.exe" } });
    getGamePath("skyrimse", "documents");
    discover({ skyrimse: { path: second.gamePath, executable: "SkyrimSE.exe" } });

    expect(getGamePath("skyrimse", "documents")).toBe(path.join(second.user, "Documents"));
  });

  it("keeps the host paths for a native Linux game", async () => {
    const { gamePath } = await makeLibrary({ prefix: false, executable: "factorio" });
    discover({ factorio: { path: gamePath, executable: "factorio" } });

    expect(getGamePath("factorio", "documents")).toBe(getVortexPath("documents"));
    expect(getGamePath("factorio", "localAppData")).toBe(getVortexPath("localAppData"));
    expect(isGamePrefixMissing("factorio")).toBe(false);
  });

  it("keeps the host paths for a game outside Steam or not discovered", async () => {
    const gamePath = await makeTempDir("standalone-");
    discover({ morrowind: { path: gamePath, executable: "morrowind.exe" } });

    expect(getGamePath("morrowind", "documents")).toBe(getVortexPath("documents"));
    expect(getGamePath("skyrimse", "documents")).toBe(getVortexPath("documents"));
  });

  it("reports a Windows game that was never started, without falling back to the home folder", async () => {
    const { gamePath, user } = await makeLibrary({ prefix: false });
    discover({ skyrimse: { path: gamePath, executable: "SkyrimSE.exe" } });

    expect(isGamePrefixMissing("skyrimse")).toBe(true);
    expect(getGamePath("skyrimse", "documents")).toBe(path.join(user, "Documents"));
  });

  it("notices the prefix once the game has been started", async () => {
    const { gamePath, user } = await makeLibrary({ prefix: false });
    discover({ skyrimse: { path: gamePath, executable: "SkyrimSE.exe" } });
    expect(isGamePrefixMissing("skyrimse")).toBe(true);

    await mkdir(user, { recursive: true });
    await writeFile(path.join(user, "..", "..", "..", "system.reg"), "");

    expect(isGamePrefixMissing("skyrimse")).toBe(false);
  });
});

describe.skipIf(process.platform === "win32")("folders for extensions", () => {
  it("answers with the folder of the game the extension registered", async () => {
    const { gamePath, user } = await makeLibrary({ prefix: true });
    discover({ onlygame: { path: gamePath, executable: "SkyrimSE.exe" } });
    assignGameToExtension("/ext/game-only", "onlygame");

    expect(getExtensionPath("/ext/game-only", "documents")).toBe(path.join(user, "Documents"));
    expect(getExtensionPath("/ext/theme", "documents")).toBe(getVortexPath("documents"));
    expect(getExtensionPath("/ext/game-only", "userData")).toBe(getVortexPath("userData"));
  });

  it("picks the managed game for an extension with several, or else an installed one", async () => {
    const first = await makeLibrary({ prefix: true });
    const second = await makeLibrary({ prefix: true });
    const games = {
      multi1: { path: first.gamePath, executable: "SkyrimSE.exe" },
      multi2: { path: second.gamePath, executable: "SkyrimSE.exe" },
      multi3: {},
    };
    let active: string | undefined = "multi2";
    initGamePaths(
      (gameId) => games[gameId],
      () => active,
    );
    ["multi3", "multi1", "multi2"].forEach((id) => assignGameToExtension("/ext/multi", id));

    expect(getExtensionPath("/ext/multi", "documents")).toContain(second.user);
    active = "skyrimse";
    expect(getExtensionPath("/ext/multi", "documents")).toContain(first.user);
  });

  it("translates a Linux user folder into the game's", async () => {
    const { gamePath, user } = await makeLibrary({ prefix: true });
    discover({ skyrimse: { path: gamePath, executable: "SkyrimSE.exe" } });
    const inDocuments = path.join(getVortexPath("documents"), "My Games", "Mods");
    const localLow = path.resolve(getVortexPath("appData"), "..", "LocalLow", "Studio");

    expect(toGameFolder("skyrimse", inDocuments)).toBe(
      path.join(user, "Documents", "My Games", "Mods"),
    );
    expect(toGameFolder("skyrimse", localLow)).toBe(
      path.join(user, "AppData", "LocalLow", "Studio"),
    );
    expect(toGameFolder("skyrimse", path.join(gamePath, "Data"))).toBe(path.join(gamePath, "Data"));
    expect(toGameFolder("unknown", inDocuments)).toBe(inDocuments);
  });

  it("keeps a Linux edition in the Linux folders despite an old Proton prefix", async () => {
    const { gamePath } = await makeLibrary({ prefix: true, executable: "game.x86_64" });
    discover({ native: { path: gamePath, executable: "game.x86_64" } });

    expect(getGamePath("native", "documents")).toBe(getVortexPath("documents"));
    expect(isGamePrefixMissing("native")).toBe(false);
  });

  it("never moves a path that is in the game, its prefix or Vortex's own folder", async () => {
    const { gamePath, user } = await makeLibrary({ prefix: true });
    discover({ skyrimse: { path: gamePath, executable: "SkyrimSE.exe" } });
    const paths = vi.spyOn(ApplicationData, "instance", "get").mockReturnValue({
      // Documents switched off, as xdg-user-dirs does it: it is the home folder then
      paths: {
        ...ApplicationData.instance.paths,
        documents: path.resolve(gamePath, "..", "..", "..", ".."),
        appData: path.resolve(gamePath, "..", "..", "..", "..", "config"),
        userData: path.resolve(gamePath, "..", "..", "..", "..", "config", "Vortex"),
      },
    } as any);
    onTestFinished(() => paths.mockRestore());
    const inGame = path.join(gamePath, "Data");
    const inPrefix = path.join(user, "Documents", "Mods");
    const own = path.join(getVortexPath("userData"), "skyrimse", "mods");

    expect(toGameFolder("skyrimse", inGame)).toBe(inGame);
    expect(toGameFolder("skyrimse", inPrefix)).toBe(inPrefix);
    expect(toGameFolder("skyrimse", own)).toBe(own);
    expect(toGameFolder("skyrimse", path.join(getVortexPath("appData"), "G"))).toBe(
      path.join(user, "AppData", "Roaming", "G"),
    );
  });

  it("answers for the game being asked about, not the managed one", async () => {
    const first = await makeLibrary({ prefix: true });
    const second = await makeLibrary({ prefix: true });
    const games = {
      scoped1: { path: first.gamePath, executable: "SkyrimSE.exe" },
      scoped2: { path: second.gamePath, executable: "SkyrimSE.exe" },
    };
    initGamePaths(
      (gameId) => games[gameId],
      () => "scoped1",
    );
    ["scoped1", "scoped2"].forEach((id) => assignGameToExtension("/ext/scoped", id));
    const ask = () => getExtensionPath("/ext/scoped", "documents");

    expect(withGame("scoped2", ask)).toContain(second.user);
    expect(ask()).toContain(first.user);
    const pending = withGame("scoped2", async () => {
      await Promise.resolve();
      return ask();
    });
    expect(await pending).toContain(second.user);
    expect(ask()).toContain(first.user);
  });

  it("keeps extensions out of a prefix that isn't set up", async () => {
    const { gamePath } = await makeLibrary({ prefix: false });
    discover({ unstarted: { path: gamePath, executable: "SkyrimSE.exe" } });
    assignGameToExtension("/ext/unstarted", "unstarted");

    expect(getExtensionPath("/ext/unstarted", "documents")).toBe(getVortexPath("documents"));
  });

  it("expects no prefix when the Windows program isn't there", async () => {
    const { gamePath } = await makeLibrary({ prefix: false, executable: "game.x86_64" });
    discover({ unknownlinux: { path: gamePath, executable: "Game.exe" } });

    expect(isGamePrefixMissing("unknownlinux")).toBe(false);
    expect(getGamePath("unknownlinux", "documents")).toBe(getVortexPath("documents"));
  });

  it("takes a game with another Windows program for a Windows game", async () => {
    const { gamePath } = await makeLibrary({ prefix: false, executable: "Launcher.EXE" });
    discover({ otherprogram: { path: gamePath, executable: "bin/Game.exe" } });

    expect(isGamePrefixMissing("otherprogram")).toBe(true);
  });
});
