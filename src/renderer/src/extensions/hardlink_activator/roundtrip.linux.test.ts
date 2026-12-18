import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, describe, expect, vi } from "vitest";

import { test } from "../../test-utils/deploymentTest";
import type { IState } from "../../types/IState";
import { normalizeModDirectoryCase } from "../mod_management/util/normalizeModCase";

const gamePaths = vi.hoisted(() => ({ data: "" }));
vi.mock("../gamemode_management/util/getGame", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getGame: () => ({ id: "skyrimse", getModPaths: () => ({ "": gamePaths.data }) }),
}));

const tempDirs: string[] = [];
const makeTempDir = (parent: string) => {
  const dir = fs.mkdtempSync(path.join(parent, "vortex-drive-"));
  tempDirs.push(dir);
  return dir;
};
afterEach(() => {
  tempDirs.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
});

function snapshot(root: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const relPath of fs.readdirSync(root, { recursive: true, encoding: "utf8" }).sort()) {
    const full = path.join(root, relPath);
    result[relPath] = fs.statSync(full).isDirectory()
      ? "folder"
      : createHash("sha256").update(fs.readFileSync(full)).digest("hex");
  }
  return result;
}

describe.skipIf(process.platform !== "linux")("hardlink deployment on Linux", () => {
  test("deploy then purge restores the game folder", async ({ makeDeployment }) => {
    const h = makeDeployment({
      files: { "SkyUI_SE.esp": "ui", "Textures/Sky/moon.dds": "moon" },
      otherMods: { Second: { "second.esp": "second", "textures/sky/sun.dds": "sun" } },
    });
    fs.writeFileSync(path.join(h.gameDir, "Skyrim.esm"), "master");
    fs.mkdirSync(path.join(h.gameDir, "Video"));
    fs.writeFileSync(path.join(h.gameDir, "Video", "BGS_Logo.bik"), "logo");
    const before = snapshot(h.gameDir);

    // what installing the second mod does
    await normalizeModDirectoryCase(h.modDir("Second"), h.gameDir, h.modDir("SomeMod"));
    const staged = snapshot(h.stagingDir);
    const first = await h.deploy();
    await h.deployMod("Second", first);

    expect(fs.readdirSync(h.gameDir).sort()).toEqual([
      "SkyUI_SE.esp",
      "Skyrim.esm",
      "Textures",
      "Video",
      "second.esp",
    ]);
    // Vortex marks folders it created so that purging can remove them
    expect(fs.readdirSync(path.join(h.gameDir, "Textures", "Sky")).sort()).toEqual([
      ".__folder_managed_by_vortex",
      "moon.dds",
      "sun.dds",
    ]);

    await h.method.purge(h.stagingDir, h.gameDir, "skyrimse");

    expect(snapshot(h.gameDir)).toEqual(before);
    expect(snapshot(h.stagingDir)).toEqual(staged);
  });

  test.skipIf(
    !fs.existsSync("/dev/shm") || fs.statSync("/dev/shm").dev === fs.statSync(os.tmpdir()).dev,
  )("refuses hardlinks across drives", ({ makeDeployment }) => {
    const h = makeDeployment({ files: { "a.esp": "a" } });
    gamePaths.data = h.gameDir;
    const stateFor = (staging: string) =>
      ({
        settings: {
          gameMode: { discovered: { skyrimse: { path: path.dirname(h.gameDir) } } },
          mods: { installPath: { skyrimse: staging } },
        },
      }) as unknown as IState;
    const t = ((text: string) => text) as never;

    const reason = h.method.isSupported(stateFor(makeTempDir("/dev/shm")), "skyrimse", "");
    expect(reason?.description(t)).toBe(
      "Works only if mods are installed on the same drive as the game.",
    );
    expect(reason?.solution?.(t)).toContain("the same drive as the game");
    expect(h.method.isSupported(stateFor(h.stagingDir), "skyrimse", "")).toBeUndefined();
  });
});
