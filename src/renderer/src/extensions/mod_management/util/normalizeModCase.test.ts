import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import type { IGame } from "../../../types/IGame";
import { alignInstalledMod, isWindowsGame, normalizeModDirectoryCase } from "./normalizeModCase";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "vortex-normcase-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe("normalizeModCase", () => {
  it("detects Windows .exe games vs native Linux games", () => {
    expect(
      isWindowsGame({ executable: () => "Starfield.exe" } as unknown as IGame, "/games/Starfield"),
    ).toBe(true);
    expect(
      isWindowsGame({ executable: () => "RimWorldLinux" } as unknown as IGame, "/games/RimWorld"),
    ).toBe(false);
    expect(isWindowsGame(undefined, "/games/Starfield")).toBe(false);
  });

  it("aligns extracted mod directories and filenames with existing deploy target casing", async () => {
    const root = await makeTempDir();
    const target = path.join(root, "Data");
    const mod = path.join(root, "mod");

    // Existing deploy target layout (matches Starfield Data/)
    await mkdir(path.join(target, "SFSE", "Plugins"), { recursive: true });
    await mkdir(path.join(target, "Interface"), { recursive: true });
    await mkdir(path.join(target, "video"), { recursive: true });
    await writeFile(path.join(target, "video", "MainMenuLoop.bk2"), "vanilla");

    // Newly extracted mod with mismatched casing
    await mkdir(path.join(mod, "sfse", "plugins"), { recursive: true });
    await writeFile(path.join(mod, "sfse", "plugins", "BakaMod.dll"), "dll");
    await mkdir(path.join(mod, "interface"), { recursive: true });
    await writeFile(path.join(mod, "interface", "hud.swf"), "swf");
    await mkdir(path.join(mod, "Video"), { recursive: true });
    await writeFile(path.join(mod, "Video", "mainmenuloop.bk2"), "modded");

    const changes = await normalizeModDirectoryCase(mod, target);
    expect(changes).toBeGreaterThanOrEqual(4);

    expect(await readFile(path.join(mod, "SFSE", "Plugins", "BakaMod.dll"), "utf8")).toBe("dll");
    expect(await readFile(path.join(mod, "Interface", "hud.swf"), "utf8")).toBe("swf");
    expect(await readFile(path.join(mod, "video", "MainMenuLoop.bk2"), "utf8")).toBe("modded");

    const top = await readdir(mod);
    expect(top.sort()).toEqual(["Interface", "SFSE", "video"]);
  });

  it("merges internal case-colliding folders inside a single mod", async () => {
    const root = await makeTempDir();
    const mod = path.join(root, "mod");

    await mkdir(path.join(mod, "Textures", "effects"), { recursive: true });
    await mkdir(path.join(mod, "textures", "decals"), { recursive: true });
    await writeFile(path.join(mod, "Textures", "effects", "a.dds"), "a");
    await writeFile(path.join(mod, "textures", "decals", "b.dds"), "b");

    await normalizeModDirectoryCase(mod);

    const top = await readdir(mod);
    expect(top).toEqual(["Textures"]);
    expect(await readFile(path.join(mod, "Textures", "effects", "a.dds"), "utf8")).toBe("a");
    expect(await readFile(path.join(mod, "Textures", "decals", "b.dds"), "utf8")).toBe("b");
  });

  it("prefers capitalized canonical dir if deploy target already has both casings", async () => {
    const root = await makeTempDir();
    const target = path.join(root, "Data");
    const mod = path.join(root, "mod");

    await mkdir(path.join(target, "SFSE", "Plugins"), { recursive: true });
    await mkdir(path.join(target, "SFSE", "plugins"), { recursive: true });
    await mkdir(path.join(mod, "SFSE", "plugins"), { recursive: true });
    await writeFile(path.join(mod, "SFSE", "plugins", "NewMod.dll"), "dll");

    await normalizeModDirectoryCase(mod, target);

    const sfseChildren = await readdir(path.join(mod, "SFSE"));
    expect(sfseChildren).toEqual(["Plugins"]);
    expect(await readFile(path.join(mod, "SFSE", "Plugins", "NewMod.dll"), "utf8")).toBe("dll");
  });

  it("keeps both files' contents reachable on collision", async () => {
    const mod = await makeTempDir();
    await mkdir(path.join(mod, "Textures"));
    await mkdir(path.join(mod, "textures"));
    await writeFile(path.join(mod, "Textures", "a.dds"), "a");
    await writeFile(path.join(mod, "textures", "b.dds"), "b");

    await normalizeModDirectoryCase(mod);

    expect(await readdir(mod)).toEqual(["Textures"]);
    expect((await readdir(path.join(mod, "Textures"))).sort()).toEqual(["a.dds", "b.dds"]);
  });

  it("never replaces a folder with a file of the same name", async () => {
    const mod = await makeTempDir();
    await mkdir(path.join(mod, "Docs"));
    await writeFile(path.join(mod, "Docs", "guide.txt"), "guide");
    await writeFile(path.join(mod, "docs"), "a file");

    await normalizeModDirectoryCase(mod);

    expect(await readFile(path.join(mod, "Docs", "guide.txt"), "utf8")).toBe("guide");
    expect(await readFile(path.join(mod, "docs"), "utf8")).toBe("a file");
  });

  it("aligns with other installed mods when the game has no such folder yet", async () => {
    const root = await makeTempDir();
    const game = path.join(root, "Data");
    const first = path.join(root, "first");
    const second = path.join(root, "second");
    await mkdir(game);
    await mkdir(path.join(first, "Textures", "Sky"), { recursive: true });
    await writeFile(path.join(first, "Textures", "Sky", "Moon.dds"), "first");
    await mkdir(path.join(second, "textures", "sky"), { recursive: true });
    await writeFile(path.join(second, "textures", "sky", "moon.dds"), "second");

    await normalizeModDirectoryCase(second, game, first);

    expect(await readFile(path.join(second, "Textures", "Sky", "Moon.dds"), "utf8")).toBe("second");
    expect(await readFile(path.join(first, "Textures", "Sky", "Moon.dds"), "utf8")).toBe("first");
  });

  it("prefers the game's spelling over another mod's", async () => {
    const root = await makeTempDir();
    const game = path.join(root, "Data");
    const other = path.join(root, "other");
    const mod = path.join(root, "mod");
    await mkdir(path.join(game, "meshes"), { recursive: true });
    await mkdir(path.join(other, "Meshes"), { recursive: true });
    await mkdir(path.join(mod, "MESHES"), { recursive: true });

    await normalizeModDirectoryCase(mod, game, other);

    expect(await readdir(mod)).toEqual(["meshes"]);
  });
});

describe.skipIf(process.platform === "win32")("alignInstalledMod", () => {
  const arrange = async (executable = "SkyrimSE.exe") => {
    const root = await makeTempDir();
    const gamePath = path.join(root, "game");
    const staging = path.join(root, "staging");
    await mkdir(path.join(gamePath, "Data", "Interface"), { recursive: true });
    const game = {
      executable: () => executable,
      getModPaths: (base: string) => ({ "": path.join(base, "Data") }),
    } as unknown as IGame;
    const addMod = async (name: string, folders: string[]) => {
      for (const folder of folders) {
        await mkdir(path.join(staging, name, folder), { recursive: true });
      }
    };
    return {
      addMod,
      align: (name: string, installed: string[] = []) =>
        alignInstalledMod(
          path.join(staging, name),
          game,
          gamePath,
          "",
          installed.map((mod) => path.join(staging, mod)),
        ),
      folders: async (name: string) => (await readdir(path.join(staging, name))).sort(),
    };
  };

  it("agrees with the game and installed mods, not with one still being extracted", async () => {
    const { addMod, align, folders } = await arrange();
    await addMod("Installed", ["Textures"]);
    await addMod("Extracting", ["MESHES", "TEXTURES"]);
    await addMod("New", ["textures", "interface", "meshes"]);

    await align("New", ["Installed"]);

    expect(await folders("New")).toEqual(["Interface", "Textures", "meshes"]);
  });

  it("gives mods that finish at the same moment one spelling", async () => {
    const { addMod, align, folders } = await arrange();
    const mods = { A: "textures", B: "Textures", C: "TEXTURES", D: "textures", E: "Textures" };
    for (const [name, folder] of Object.entries(mods)) {
      await addMod(name, [folder]);
    }

    await Promise.all(Object.keys(mods).map((name) => align(name)));

    const spellings = await Promise.all(Object.keys(mods).map(folders));
    expect(new Set(spellings.flat()).size).toBe(1);
  });

  it("keeps aligning after one mod failed", async () => {
    const { addMod, align, folders } = await arrange();
    await addMod("New", ["interface"]);

    await Promise.allSettled([align("Missing"), align("New")]);

    expect(await folders("New")).toEqual(["Interface"]);
  });

  it("spells the INI tweaks folder the way Vortex looks for it", async () => {
    const { addMod, align, folders } = await arrange();
    await addMod("Installed", ["INI TWEAKS"]);
    await addMod("New", ["ini tweaks"]);

    await align("New", ["Installed"]);

    expect(await folders("New")).toEqual(["Ini Tweaks"]);
  });

  it("leaves mods of native Linux games alone", async () => {
    const { addMod, align, folders } = await arrange("factorio");
    await addMod("New", ["interface", "ini tweaks"]);

    await align("New");

    expect(await folders("New")).toEqual(["ini tweaks", "interface"]);
  });
});
