import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import getVortexPath from "../getVortexPath";
import { readHeroicLibrary } from "./heroic";

describe("readHeroicLibrary", () => {
  let root: string;
  let config: string;

  const write = async (relPath: string, content: unknown) => {
    const filePath = path.join(config, relPath);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, typeof content === "string" ? content : JSON.stringify(content));
  };
  const install = async (name: string) => {
    const gamePath = path.join(root, "Games", name);
    await mkdir(gamePath, { recursive: true });
    return gamePath;
  };
  const gogGame = (appName: string, installPath: string, more: object = {}) => ({
    appName,
    install_path: installPath,
    platform: "windows",
    executable: "",
    is_dlc: false,
    ...more,
  });

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "vortex-heroic-"));
    config = path.join(root, "heroic");
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("reads a GOG game that runs through Proton", async () => {
    const gamePath = await install("Skyrim");
    await write("gog_store/installed.json", { installed: [gogGame("1711230643", gamePath)] });
    await write("store_cache/gog_library.json", {
      games: [{ app_name: "1711230643", title: "Skyrim Anniversary" }],
    });
    await write("GamesConfig/1711230643.json", {
      "1711230643": {
        winePrefix: "/prefixes/Skyrim",
        wineVersion: { bin: "/proton/proton", name: "Proton - GE", type: "proton" },
      },
      version: "v0",
    });

    expect(readHeroicLibrary([config])).toEqual([
      expect.objectContaining({
        launcher: "heroic",
        store: "gog",
        appid: "1711230643",
        name: "Skyrim Anniversary",
        gamePath,
        windows: true,
        prefixPath: "/prefixes/Skyrim/pfx",
        runner: { type: "proton", bin: "/proton/proton" },
        launchUrl: "heroic://launch/gog/1711230643",
      }),
    ]);
  });

  it("gives a Linux build no prefix", async () => {
    const gamePath = await install("Stardew");
    await write("gog_store/installed.json", {
      installed: [gogGame("1453375253", gamePath, { platform: "linux" })],
    });

    const [game] = readHeroicLibrary([config]);
    expect(game).toMatchObject({ windows: false, name: "Stardew" });
    expect(game.prefixPath).toBeUndefined();
  });

  it("reads an Epic game, with the default settings for Wine", async () => {
    const gamePath = await install("Control");
    await write("legendaryConfig/legendary/installed.json", {
      Calluna: {
        app_name: "Calluna",
        title: "Control",
        install_path: gamePath,
        executable: "Control.exe",
        platform: "Windows",
        is_dlc: false,
      },
    });
    await write("legendaryConfig/legendary/metadata/Calluna.json", {
      metadata: { id: "item", namespace: "calluna" },
    });
    await write("config.json", {
      defaultSettings: {
        winePrefix: "/prefixes/default",
        wineVersion: { bin: "/usr/bin/wine", name: "Wine", type: "wine" },
      },
    });

    expect(readHeroicLibrary([config])).toEqual([
      expect.objectContaining({
        store: "epic",
        appid: "Calluna",
        name: "Control",
        executable: "Control.exe",
        prefixPath: "/prefixes/default",
        runner: { type: "wine", bin: "/usr/bin/wine" },
        launchUrl: "heroic://launch/legendary/Calluna",
        catalogItemId: "item",
        catalogNamespace: "calluna",
      }),
    ]);
  });

  it("skips DLC, removed games and entries it doesn't understand", async () => {
    const gamePath = await install("Game");
    await write("gog_store/installed.json", {
      installed: [
        gogGame("1", gamePath, { is_dlc: true }),
        gogGame("2", path.join(root, "gone")),
        { appName: 3 },
        null,
        gogGame("4", gamePath),
      ],
    });

    expect(readHeroicLibrary([config]).map((game) => game.appid)).toEqual(["4"]);
  });

  it("keeps one store's games when the other's file is damaged", async () => {
    await write("legendaryConfig/legendary/installed.json", '{"Call');
    await write("gog_store/installed.json", { installed: [gogGame("4", await install("Game"))] });

    expect(readHeroicLibrary([config]).map((game) => game.appid)).toEqual(["4"]);
  });

  it("is empty without Heroic", () => {
    expect(readHeroicLibrary([path.join(root, "nothing")])).toEqual([]);
  });

  it("uses Heroic's shared prefix when none is set", async () => {
    await write("gog_store/installed.json", { installed: [gogGame("4", await install("Game"))] });

    expect(readHeroicLibrary([config])[0].prefixPath).toBe(
      path.join(getVortexPath("home"), "Games", "Heroic", "Prefixes", "shared"),
    );
  });

  it("keeps the last known games while a file is being written", async () => {
    await write("gog_store/installed.json", { installed: [gogGame("4", await install("Game"))] });
    expect(readHeroicLibrary([config])).toHaveLength(1);

    await write("gog_store/installed.json", '{"inst');
    expect(readHeroicLibrary([config])).toHaveLength(1);
    await write("gog_store/installed.json", { installed: [] });
    expect(readHeroicLibrary([config])).toEqual([]);
  });
});
