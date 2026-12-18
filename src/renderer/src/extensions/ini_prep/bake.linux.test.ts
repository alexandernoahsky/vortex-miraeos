import * as nodeFs from "node:fs";
import * as path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeMod, makeProfile } from "../../test-utils/builders";
import { makeTempDir, writeInto } from "../../test-utils/tempDir";
import type { IExtensionContext } from "../../types/IExtensionContext";
import { initGamePaths } from "../../util/linux/gamePaths";
import type { IMod } from "../mod_management/types/IMod";
import init from "./index";

vi.mock("../../util/selectors", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  installPathForGame: (state: { staging: string }) => state.staging,
}));

async function arrange(options: { prefix: boolean }) {
  const root = await makeTempDir("ini-bake-");
  const steamApps = path.join(root, "steamapps");
  const gamePath = path.join(steamApps, "common", "Skyrim Special Edition");
  nodeFs.mkdirSync(gamePath, { recursive: true });
  nodeFs.writeFileSync(
    path.join(steamApps, "appmanifest_489830.acf"),
    '"AppState"\n{\n"installdir" "Skyrim Special Edition"\n}\n',
  );
  const pfx = path.join(steamApps, "compatdata", "489830", "pfx");
  const iniDir = path.join(
    pfx,
    "drive_c/users/steamuser/Documents/My Games/Skyrim Special Edition",
  );
  if (options.prefix) {
    nodeFs.mkdirSync(iniDir, { recursive: true });
    nodeFs.writeFileSync(path.join(pfx, "system.reg"), "");
    nodeFs.writeFileSync(
      path.join(iniDir, "Skyrim.ini"),
      "[General]\r\nsLanguage=ENGLISH\r\n[Display]\r\niShadowMapResolution=2048\r\n",
    );
  }
  initGamePaths(() => ({ path: gamePath, executable: "SkyrimSE.exe" }));

  const staging = path.join(root, "staging");
  await writeInto(staging, "ShadowMod/Ini Tweaks/Shadows [Skyrim].ini");
  nodeFs.writeFileSync(
    path.join(staging, "ShadowMod/Ini Tweaks/Shadows [Skyrim].ini"),
    "[Display]\r\niShadowMapResolution=4096\r\n",
  );

  const state = {
    staging,
    settings: {
      gameMode: { discovered: { skyrimse: { path: gamePath, store: "steam" } } },
    },
  };
  const errors = vi.fn();
  const handlers: Record<string, (gameId: string) => void> = {};
  let bake: (gameId: string, mods: IMod[], profile: unknown) => PromiseLike<void>;
  init({
    registerTableAttribute: vi.fn(),
    registerTest: vi.fn(),
    once: (cb: () => void) => cb(),
    api: {
      store: { getState: () => state },
      translate: (input: string) => input,
      events: {
        on: (event: string, cb: (gameId: string) => void) => {
          handlers[event] = cb;
        },
      },
      onAsync: (_event: string, cb: typeof bake) => {
        bake = cb;
      },
      emitAndAwait: () => Promise.resolve([]),
      showErrorNotification: errors,
    },
  } as unknown as IExtensionContext);
  const run = (mods: IMod[]) => bake("skyrimse", mods, makeProfile({ gameId: "skyrimse" }));
  const readIni = () => nodeFs.readFileSync(path.join(iniDir, "Skyrim.ini"), "utf8");
  // switching to the game backs up its INI files before anything is baked
  handlers["gamemode-activated"]("skyrimse");
  if (options.prefix) {
    await vi.waitFor(() => {
      expect(nodeFs.existsSync(path.join(iniDir, "Skyrim.ini.base"))).toBe(true);
      expect(nodeFs.existsSync(path.join(iniDir, "Skyrim.ini.baked"))).toBe(true);
    });
  }
  return { run, readIni, errors, pfx };
}

const tweakMod = makeMod({
  installationPath: "ShadowMod",
  enabledINITweaks: ["Shadows [Skyrim].ini"],
} as Partial<IMod>);

afterEach(() => {
  initGamePaths(() => undefined);
});

describe.skipIf(process.platform === "win32")("baking INI settings under Proton", () => {
  it("applies an enabled tweak and takes it back out again", async () => {
    const { run, readIni, errors } = await arrange({ prefix: true });

    await run([tweakMod]);
    expect(readIni()).toBe(
      "[General]\r\nsLanguage=ENGLISH\r\n[Display]\r\niShadowMapResolution=4096\r\n",
    );

    await run([]);
    expect(readIni()).toBe(
      "[General]\r\nsLanguage=ENGLISH\r\n[Display]\r\niShadowMapResolution=2048\r\n",
    );
    expect(errors).not.toHaveBeenCalled();
  });

  it("creates nothing for a game that was never started", async () => {
    const { run, errors, pfx } = await arrange({ prefix: false });

    await run([tweakMod]);

    expect(nodeFs.existsSync(pfx)).toBe(false);
    expect(errors).not.toHaveBeenCalled();
  });
});
