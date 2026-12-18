import { chmod, mkdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "../../test-utils/tempDir";
import { getConfiguredProtonName, getProtonInfo, resolveProtonPath } from "./proton";

const SKYRIM_SE = "489830";

async function makeSteam(tools: Record<string, string> = {}): Promise<string> {
  const steam = await makeTempDir("steam-");
  await mkdir(path.join(steam, "config"), { recursive: true });
  await mkdir(path.join(steam, "compatibilitytools.d"));
  await mkdir(path.join(steam, "steamapps", "common"), { recursive: true });
  const mapping = Object.entries(tools)
    .flatMap(([appId, name]) => [`"${appId}"`, "{", `"name" "${name}"`, `"priority" "75"`, "}"])
    .join("\n");
  const keys = ["InstallConfigStore", "Software", "Valve", "Steam", "CompatToolMapping"];
  const open = keys.map((key) => `"${key}"\n{`).join("\n");
  await writeFile(
    path.join(steam, "config", "config.vdf"),
    [open, mapping, ...keys.map(() => "}")].join("\n"),
  );
  return steam;
}

async function makeProton(dir: string): Promise<string> {
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "proton"), "#!/bin/sh\n");
  await chmod(path.join(dir, "proton"), 0o755);
  return dir;
}

const manifest = (name: string, installPath: string) => `"compatibilitytools"
{
  "compat_tools"
  {
    "${name}" // Internal name of this tool
    {
      // relative to this file, or absolute
      "install_path" "${installPath}"
      "display_name" "${name} (11-17)"
    }
  }
}
`;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getConfiguredProtonName", () => {
  it("falls back to the Steam-wide default", async () => {
    const steam = await makeSteam({ "0": "GE-Proton" });
    expect(await getConfiguredProtonName(steam, SKYRIM_SE)).toBe("GE-Proton");
  });

  it("prefers the game's own tool", async () => {
    const steam = await makeSteam({ "0": "GE-Proton", [SKYRIM_SE]: "proton_9" });
    expect(await getConfiguredProtonName(steam, SKYRIM_SE)).toBe("proton_9");
  });

  it("uses the default when the game's entry has no name", async () => {
    const steam = await makeSteam({ "0": "GE-Proton", [SKYRIM_SE]: "" });
    expect(await getConfiguredProtonName(steam, SKYRIM_SE)).toBe("GE-Proton");
  });

  it("is undefined when Steam has neither", async () => {
    const steam = await makeSteam();
    expect(await getConfiguredProtonName(steam, SKYRIM_SE)).toBeUndefined();
  });
});

describe("resolveProtonPath", () => {
  it("follows an absolute install_path in a loose manifest", async () => {
    const steam = await makeSteam();
    const proton = await makeProton(path.join(await makeTempDir("system-"), "Custom-Build"));
    await writeFile(
      path.join(steam, "compatibilitytools.d", "custom.vdf"),
      manifest("Test-Proton", proton),
    );
    expect(await resolveProtonPath(steam, "Test-Proton")).toBe(proton);
  });

  it("resolves a relative install_path against the manifest's folder", async () => {
    const steam = await makeSteam();
    const proton = await makeProton(path.join(steam, "compatibilitytools.d", "some-folder"));
    await writeFile(path.join(proton, "compatibilitytool.vdf"), manifest("Test-Proton", "."));
    expect(await resolveProtonPath(steam, "Test-Proton")).toBe(proton);
  });

  it("searches STEAM_EXTRA_COMPAT_TOOLS_PATHS", async () => {
    const steam = await makeSteam();
    const extra = await makeTempDir("extra-");
    const proton = await makeProton(path.join(extra, "Test-Proton"));
    vi.stubEnv("STEAM_EXTRA_COMPAT_TOOLS_PATHS", `/nonexistent:${extra}`);
    expect(await resolveProtonPath(steam, "Test-Proton")).toBe(proton);
  });

  it("skips a tool folder that holds no proton", async () => {
    const steam = await makeSteam();
    await mkdir(path.join(steam, "compatibilitytools.d", "Test-Proton"));
    const extra = await makeTempDir("extra-");
    const proton = await makeProton(path.join(extra, "Test-Proton"));
    vi.stubEnv("STEAM_EXTRA_COMPAT_TOOLS_PATHS", extra);
    expect(await resolveProtonPath(steam, "Test-Proton")).toBe(proton);
  });

  it("ignores a manifest it cannot parse", async () => {
    const steam = await makeSteam();
    const tools = path.join(steam, "compatibilitytools.d");
    await writeFile(path.join(tools, "broken.vdf"), '"compatibilitytools" { "oops');
    const proton = await makeProton(path.join(tools, "folder"));
    await writeFile(path.join(tools, "working.vdf"), manifest("Test-Proton", "folder"));
    expect(await resolveProtonPath(steam, "Test-Proton")).toBe(proton);
  });
});

it("runs a game left on default with the Steam-wide Proton, not the newest official one", async () => {
  const steam = await makeSteam({ "0": "Test-Proton" });
  await makeProton(path.join(steam, "steamapps", "common", "Proton Hotfix"));
  const proton = await makeProton(path.join(steam, "compatibilitytools.d", "Test-Proton"));
  const library = path.join(steam, "steamapps");
  await mkdir(path.join(library, "compatdata", SKYRIM_SE), { recursive: true });

  expect(await getProtonInfo(steam, library, SKYRIM_SE)).toEqual({
    usesProton: true,
    compatDataPath: path.join(library, "compatdata", SKYRIM_SE),
    protonPath: proton,
  });
});
