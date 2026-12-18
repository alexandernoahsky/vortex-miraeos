import * as fs from "node:fs";
import * as path from "node:path";

import turbowalk, { type IEntry } from "turbowalk";
import { describe, expect } from "vitest";

import { test } from "../../test-utils/deploymentTest";

// Windows walks directories through its own API; this covers the walker every other platform uses.
describe.skipIf(process.platform === "win32")("hardlink purge without the Windows API", () => {
  test("the directory walker reports idStr and linkCount", async ({ makeDeployment }) => {
    const h = makeDeployment({ files: { "SkyUI_SE.esp": "esp data" } });
    await h.deploy();

    const walk = async (dir: string) => {
      const found: IEntry[] = [];
      await turbowalk(dir, (entries) => found.push(...entries), { details: true });
      return found.find((entry) => path.basename(entry.filePath) === "SkyUI_SE.esp");
    };
    const deployed = await walk(h.gameDir);
    const staged = await walk(h.modDir("SomeMod"));

    const { ino } = fs.lstatSync(h.inGame("SkyUI_SE.esp"), { bigint: true });
    expect(deployed?.idStr).toBe(ino.toString());
    expect(staged?.idStr).toBe(ino.toString());
    expect(deployed?.linkCount).toBe(2);
  });

  test("purge removes the deployed links and nothing else", async ({ makeDeployment }) => {
    const h = makeDeployment({
      files: { "SkyUI_SE.esp": "esp data", "textures/sky/moon.dds": "moon" },
    });
    await h.deploy();

    const gameFile = path.join(h.gameDir, "Skyrim.esm");
    fs.writeFileSync(gameFile, "game data");
    const linkedElsewhere = path.join(h.gameDir, "Update.esm");
    fs.writeFileSync(linkedElsewhere, "game update");
    fs.linkSync(linkedElsewhere, path.join(path.dirname(h.gameDir), "Update.bak"));

    await h.method.purge(h.stagingDir, h.gameDir, "skyrimse");

    expect(h.deployedFiles()).toEqual([]);
    expect(fs.readFileSync(gameFile, "utf8")).toBe("game data");
    expect(fs.readFileSync(linkedElsewhere, "utf8")).toBe("game update");
    expect(fs.readFileSync(path.join(h.modDir("SomeMod"), "SkyUI_SE.esp"), "utf8")).toBe(
      "esp data",
    );
    expect(fs.readFileSync(path.join(h.modDir("SomeMod"), "textures/sky/moon.dds"), "utf8")).toBe(
      "moon",
    );
  });

  test("purge keeps empty folders it didn't create", async ({ makeDeployment }) => {
    const h = makeDeployment({ files: { "textures/sky/moon.dds": "moon" } });
    const gameFolder = path.join(h.gameDir, "override", "empty");
    fs.mkdirSync(gameFolder, { recursive: true });
    await h.deploy();

    await h.method.purge(h.stagingDir, h.gameDir, "skyrimse");

    expect(fs.existsSync(gameFolder)).toBe(true);
    expect(fs.existsSync(path.join(h.gameDir, "textures"))).toBe(false);
  });
});
