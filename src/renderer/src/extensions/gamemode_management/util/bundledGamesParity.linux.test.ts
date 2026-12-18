import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import * as actions from "../../../actions";
import { ApplicationData } from "../../../applicationData";
import {
  makeApiHarness,
  makeBlacklistGame,
  makeRealDeploymentMethod,
} from "../../../test-utils/builders";
import { entryPoints, type ILoadedGames, loadBundledGames } from "../../../test-utils/bundledGames";
import { installDiskFS } from "../../../test-utils/fsApi";
import { STEAM_APPS } from "../../../test-utils/steamApps";
import type { IGame } from "../../../types/IGame";
import * as vortexUtil from "../../../util/api";
import { caseTolerantFs } from "../../../util/caseTolerantFs";
import * as vortexFs from "../../../util/fs";
import GameStoreHelper from "../../../util/GameStoreHelper";
import { initGamePaths } from "../../../util/linux/gamePaths";
import { LauncherStore } from "../../../util/linux/LauncherStore";
import local from "../../../util/local";
import * as selectors from "../../../util/selectors";
import hardlinkInit from "../../hardlink_activator";
import BlacklistSet from "../../mod_management/util/BlacklistSet";
import { normalizeModDirectoryCase } from "../../mod_management/util/normalizeModCase";
import type { IDiscoveryResult } from "../types/IDiscoveryResult";
import { quickDiscovery } from "./discovery";
import { getModType, registerModType } from "./modTypeExtensions";
import { adaptGame, verifyRequiredFiles } from "./nativeGame";

// the programs here are text files
vi.mock("exe-version", () => {
  const version = () => "1.0.0.0";
  return {
    default: version,
    getFileVersion: version,
    getProductVersion: version,
    getFileVersionLocalized: version,
    getProductVersionLocalized: version,
  };
});

type Edition = "Windows" | "Linux";

interface IResult {
  name: string;
  store: string;
  /** where mods go, shortened; keyed by mod type */
  modPaths: string[];
  problems: string[];
}

/** Games the extension doesn't look for on Steam, installed with Heroic instead. */
const HEROIC: Record<string, { store: "gog" | "epic"; id: string; registry?: string }> = {
  untitledgoosegame: { store: "epic", id: "Flour" },
  nwn: {
    store: "gog",
    id: "1207658890",
    registry: "Software\\\\Wow6432Node\\\\Bioware\\\\NWN\\\\Neverwinter",
  },
  neverwinter2: {
    store: "gog",
    id: "1207658926",
    registry: "Software\\\\Wow6432Node\\\\obsidian\\\\nwn 2\\\\neverwinter",
  },
};

/** In no store; the user points Vortex to it, as on Windows. */
const BY_HAND = ["daggerfallunity"];

/** Installed into the folder of the game it changes. */
const INSTALLED_INTO: Record<string, string> = { nehrim: "oblivion" };

/** What the extension reads from the game's own files. */
const CONTENTS: Record<string, Record<string, string>> = {
  warthunder: { "config.blk": 'sound{\n  speakerMode:t="auto"\n}\n' },
  worldoftanks: {
    "version.xml": "<version.xml><version> v.1.30.0.0 #1</version></version.xml>",
    "res_mods/1.30.0.0/readme.txt": "",
  },
};

/** Folders that come with a Linux edition. */
const LINUX_FOLDERS: Record<string, string> = { kotor2: "steamassets/Override" };

/** Where the mods of these Linux editions go isn't known for certain, so they aren't offered. */
const UNSUPPORTED_LINUX = ["survivingmars", "totalwarthreekingdoms"];

const root =
  process.platform === "win32" ? "" : fs.mkdtempSync(path.join(os.tmpdir(), "vortex-parity-"));

/** An extension waiting for an answer it never gets shouldn't hold up the others. */
function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("didn't finish")), 5000);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

function write(filePath: string, content = "") {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function snapshot(folder: string): string[] {
  return fs
    .readdirSync(folder, { recursive: true, encoding: "utf8" })
    .sort()
    .map((relPath) => {
      const full = path.join(folder, relPath);
      return fs.statSync(full).isDirectory()
        ? `${relPath}/`
        : `${relPath} ${createHash("sha1").update(fs.readFileSync(full)).digest("hex")}`;
    });
}

/** The folders Vortex and the extensions ask for, all inside one fake home. */
function sandbox(edition: Edition) {
  const home = path.join(root, edition);
  const paths = {
    ...ApplicationData.instance.paths,
    home,
    documents: path.join(home, "Documents"),
    appData: path.join(home, ".config"),
    localAppData: path.join(home, ".local", "share"),
    userData: path.join(home, ".config", "Vortex"),
  };
  vi.spyOn(ApplicationData, "instance", "get").mockReturnValue({ paths } as ApplicationData);
  for (const [name, value] of [
    ["HOME", home],
    ["XDG_CONFIG_HOME", paths.appData],
    ["XDG_DATA_HOME", paths.localAppData],
    ["LOCALAPPDATA", paths.localAppData],
  ]) {
    vi.stubEnv(name, value);
  }
  return { home, paths, steam: path.join(paths.localAppData, "Steam") };
}

/** The files the extension wants to see, for one edition. */
function installFiles(game: IGame, gamePath: string, edition: Edition) {
  const app = STEAM_APPS[game.id];
  const named = game.executable(gamePath);
  const program = (edition === "Linux" ? app.linuxProgram : app?.windowsProgram) ?? named;
  const wanted = (game.requiredFiles ?? []).filter((file) => typeof file === "string");
  const files =
    edition === "Linux"
      ? wanted.filter((file) => !/\.exe$/i.test(file))
      : wanted.filter((file) => file !== named || program === named);
  if (edition === "Windows" && !/\.(exe|bat)$/i.test(program)) {
    throw new Error(`${game.id}: ${program} isn't a Windows program`);
  }
  // longest first, as some games list a folder as well as files in it
  for (const file of [program, ...files].toSorted((lhs, rhs) => rhs.length - lhs.length)) {
    const filePath = path.join(gamePath, file.replace(/\\/g, "/"));
    if (!fs.existsSync(filePath)) {
      write(filePath, file);
    }
  }
}

function createPrefix(pfx: string, user = "steamuser", registry = "") {
  for (const folder of ["Documents", "AppData/Local", "AppData/LocalLow", "AppData/Roaming"]) {
    fs.mkdirSync(path.join(pfx, "drive_c", "users", user, folder), { recursive: true });
  }
  fs.mkdirSync(path.join(pfx, "dosdevices"), { recursive: true });
  fs.symlinkSync("/", path.join(pfx, "dosdevices", "z:"));
  write(path.join(pfx, "system.reg"), `WINE REGISTRY Version 2\n${registry}`);
}

/** Linux editions whose folder is the Windows one's equivalent, but wasn't confirmed anywhere. */
const UNCONFIRMED = ["7daystodie", "battletech", "grimrock", "torchlight2"];

const STORES: Record<string, string> = {
  steam: "Steam",
  gog: "GOG, with Heroic",
  epic: "Epic, with Heroic",
};

function describeResults(results: Record<Edition, Map<string, IResult>>, placeholders: string[]) {
  const folder = (result: IResult | undefined) =>
    result?.modPaths[0] !== undefined ? `\`${result.modPaths[0]}\`` : undefined;
  const rows = [...results.Windows]
    .toSorted(([, lhs], [, rhs]) => lhs.name.localeCompare(rhs.name, "en"))
    .map(([id, windows]) => {
      const linux = results.Linux.get(id);
      const linuxCell =
        linux === undefined
          ? "none"
          : linux.problems.length > 0
            ? "not supported, use the Windows edition"
            : `${folder(linux)}${UNCONFIRMED.includes(id) ? " (unconfirmed)" : ""}`;
      const passed = windows.problems.length === 0 ? "passed" : windows.problems.join("; ");
      const store = STORES[windows.store] ?? windows.store;
      return `| ${windows.name} | ${store} | ${folder(windows)} | ${passed} | ${linuxCell} |`;
    });
  return `# Game support on Linux

This table is written by \`bundledGamesParity.linux.test.ts\`. Change the test, not this file, and
update it with \`pnpm exec vitest run -u bundledGamesParity\` from \`src/renderer\`.

For every game extension that comes with Vortex, the test installs the game in a made-up Steam or
Heroic library, lets Vortex find it and set it up, deploys two mods to each of its mod folders,
removes them, and compares every file with how it was before. The game files are stand-ins, so
**the test doesn't show that a game runs or loads its mods**.

- \`<game>\` is the folder the game is installed in, \`<prefix>\` the user's folder in its Proton or
  Wine prefix, \`~\` the home folder.
- "Tested with" is where the test installed the game. Other stores may work too.
- "Unconfirmed" means we found no source for where that Linux edition looks for mods.
  For X4: Foundations that goes for the mods it keeps in its documents folder.
- 7 Days to Die asks for its mod folder; the table shows the one it suggests.
- Games that Proton or their anti-cheat don't run on Linux are not marked.

| Game | Tested with | Mods, Windows edition | Find, deploy, remove | Mods, Linux edition |
| --- | --- | --- | --- | --- |
${rows.join("\n")}

## Not in the table

- Microsoft Flight Simulator: its extension only supports Windows.
- Games from the Xbox app: there is no such app on Linux.
- Games whose extension Vortex downloads when you first manage them: ${placeholders
    .map((name) => `\`${name.replace(/^game-/, "")}\``)
    .join(", ")}. They use the same game support, but weren't tested.
`;
}

async function checkEdition(
  edition: Edition,
  placeholders: Set<string>,
): Promise<Map<string, IResult>> {
  const { home, paths, steam } = sandbox(edition);
  const discovered: Record<string, IDiscoveryResult> = {};
  // looks for Steam when it is created
  write(
    path.join(steam, "config", "libraryfolders.vdf"),
    `"libraryfolders"\n{\n"0"\n{\n"path" "${steam}"\n}\n}\n`,
  );
  const { Steam } = await vi.importActual<any>("../../../util/Steam");
  const steamStore = new Steam();
  const stores = [
    steamStore,
    new LauncherStore("gog", "GOG", 15),
    new LauncherStore("epic", "Epic", 60),
  ];
  const helper = GameStoreHelper;
  helper.attach(() => stores);
  let activeGame = "";
  const { api } = makeApiHarness({});
  const loaded: ILoadedGames = loadBundledGames({
    fs: caseTolerantFs(vortexFs),
    modules: { util: vortexUtil, selectors, actions },
    state: () => {
      const state = api.getState();
      const profile = { id: "profile", gameId: activeGame, name: "Default", modState: {} };
      return {
        ...state,
        settings: {
          ...state.settings,
          profiles: { activeProfileId: "profile", lastActiveProfile: { [activeGame]: "profile" } },
        },
        persistent: { ...state.persistent, profiles: { profile }, mods: { [activeGame]: {} } },
      };
    },
    discovered: () => discovered as Record<string, { path: string }>,
    storeHelper: helper,
    steamApps: () => installedApps,
  });
  expect(loaded.failures).toEqual([]);
  loaded.placeholders.forEach((name) => placeholders.add(name));
  const games = loaded.games.filter(
    ({ game }) => edition === "Windows" || STEAM_APPS[game.id]?.linuxProgram !== undefined,
  );

  // install everything
  fs.mkdirSync(path.join(steam, "steamapps", "common"), { recursive: true });
  const gamePaths = new Map<string, string>();
  const heroic = { gog: [] as object[], epic: {} as Record<string, object> };
  for (const { game } of games) {
    const app = STEAM_APPS[game.id];
    const folder = STEAM_APPS[INSTALLED_INTO[game.id]]?.folder ?? app?.folder;
    const other = HEROIC[game.id];
    const gamePath =
      app !== undefined
        ? path.join(steam, "steamapps", "common", folder)
        : path.join(home, "Games", game.id);
    gamePaths.set(game.id, gamePath);
    fs.mkdirSync(gamePath, { recursive: true });
    for (const [file, content] of Object.entries(CONTENTS[game.id] ?? {})) {
      write(path.join(gamePath, file), content);
    }
    if (edition === "Linux" && LINUX_FOLDERS[game.id] !== undefined) {
      fs.mkdirSync(path.join(gamePath, LINUX_FOLDERS[game.id]), { recursive: true });
    }
    installFiles(game, gamePath, edition);
    if (app !== undefined) {
      write(
        path.join(steam, "steamapps", `appmanifest_${app.appId}.acf`),
        `"AppState"\n{\n"appid" "${app.appId}"\n"name" "${app.name}"\n"StateFlags" "4"\n` +
          `"installdir" "${app.folder}"\n}\n`,
      );
      const pfx = path.join(steam, "steamapps", "compatdata", app.appId, "pfx");
      if (edition === "Windows" && !fs.existsSync(pfx)) {
        createPrefix(pfx);
      }
    } else if (other !== undefined) {
      const prefix = path.join(home, "Games", "Heroic", "Prefixes", game.id);
      createPrefix(
        prefix,
        os.userInfo().username,
        other.registry &&
          `\n[${other.registry}] 1\n"Location"="Z:${gamePath.replaceAll("/", "\\\\")}"\n`,
      );
      write(
        path.join(paths.appData, "heroic", "GamesConfig", `${other.id}.json`),
        JSON.stringify({
          [other.id]: { winePrefix: prefix, wineVersion: { type: "wine", bin: "/usr/bin/wine" } },
        }),
      );
      const install = { install_path: gamePath, executable: "", is_dlc: false };
      if (other.store === "gog") {
        heroic.gog.push({ ...install, appName: other.id, platform: "windows" });
      } else {
        heroic.epic[other.id] = {
          ...install,
          app_name: other.id,
          title: game.name,
          platform: "Windows",
        };
      }
    }
  }
  const heroicDir = path.join(paths.appData, "heroic");
  write(
    path.join(heroicDir, "gog_store", "installed.json"),
    JSON.stringify({ installed: heroic.gog }),
  );
  write(
    path.join(heroicDir, "legendaryConfig", "legendary", "installed.json"),
    JSON.stringify(heroic.epic),
  );
  for (const store of stores) {
    await store.reloadGames();
  }
  const installedApps = await steamStore.allGames();

  // find them the way Vortex does on startup
  Object.assign(local("gamemode-management", {}), {
    gameModeManager: { gameStores: stores },
    extensionGames: games.map(({ game }) => game),
    extensionStubs: [],
  });
  initGamePaths((id) => discovered[id]);
  games.forEach(({ game }) => adaptGame(game));
  const stuck = new Map<string, string>();
  await Promise.all(
    games.map(({ game }) =>
      inTime(
        quickDiscovery(
          [game],
          discovered,
          (id, result) => {
            discovered[id] = result;
          },
          () => undefined,
        ),
      ).catch((err) => stuck.set(game.id, (err as Error).message)),
    ),
  );

  const method = makeRealDeploymentMethod(api, hardlinkInit);
  const shorten = (input: string, gamePath: string) =>
    input
      .replace(gamePath, "<game>")
      .replace(/^.*\/drive_c\/users\/[^/]+/, "<prefix>")
      .replace(home, "~");
  const results = new Map<string, IResult>();
  for (const { game, modTypes } of games) {
    const gamePath = gamePaths.get(game.id);
    const result: IResult = {
      name: game.name.replace(/\s+/g, " "),
      store: "",
      modPaths: [],
      problems: [],
    };
    results.set(game.id, result);
    if (BY_HAND.includes(game.id)) {
      discovered[game.id] = { path: gamePath, pathSetManually: true };
    }
    activeGame = game.id;
    const discovery = discovered[game.id];
    if (discovery?.path !== gamePath) {
      result.problems.push(`not found (${stuck.get(game.id) ?? discovery?.path})`);
      continue;
    }
    result.store = BY_HAND.includes(game.id) ? "chosen by hand" : (discovery.store ?? "registry");
    // checked when the user starts managing the game
    try {
      await verifyRequiredFiles(game.requiredFiles, gamePath);
      fs.statSync(path.join(gamePath, game.executable(gamePath)));
    } catch (err) {
      result.problems.push(`missing ${path.relative(gamePath, (err as any).path)}`);
      continue;
    }
    try {
      await inTime(Promise.resolve(game.setup?.(discovery)));
    } catch (err) {
      result.problems.push(`setup: ${(err as Error).message}`);
      continue;
    }

    const targets: Array<[string, () => string]> = [
      ["", () => path.resolve(gamePath, game.queryModPath(gamePath))],
      ...modTypes
        .filter(({ isSupported }) => isSupported(game.id) === true)
        .map(({ id, isSupported, getPath }): [string, () => string] => [
          id,
          () => {
            // the list is Vortex's own, so the editions mustn't share names
            const name = `${edition}-${id}`;
            registerModType(name, 50, isSupported, getPath, undefined);
            return getModType(name).getPath(game);
          },
        ]),
    ];
    for (const [modType, getTarget] of targets) {
      try {
        const target = getTarget();
        if (modType !== "" && target === undefined) {
          continue; // a tool Vortex keeps for itself
        }
        const label = `${modType !== "" ? `${modType}: ` : ""}${shorten(target, gamePath)}`;
        result.modPaths.push(label);
        const prefix = path.join(
          steam,
          "steamapps",
          "compatdata",
          STEAM_APPS[game.id]?.appId ?? "-",
          "pfx",
        );
        const allowed = [
          gamePath,
          edition === "Linux" ? home : prefix,
          path.join(home, "Games", "Heroic", "Prefixes", game.id),
        ];
        if (!allowed.some((folder) => `${target}/`.startsWith(`${folder}/`))) {
          result.problems.push(`mods go to ${target}`);
          continue;
        }
        fs.mkdirSync(target, { recursive: true });
        write(path.join(target, "Existing Folder", "own.txt"), "the game's");
        const before = snapshot(target);

        const staging = path.join(home, "staging", game.id, modType || "default");
        write(path.join(staging, "ModA", "a.txt"), "a");
        write(path.join(staging, "ModA", "existing folder", "b.txt"), "b");
        write(path.join(staging, "ModB", "New Folder", "c.txt"), "c");
        await normalizeModDirectoryCase(path.join(staging, "ModA"), target);
        const staged = snapshot(staging);
        const normalize = (input: string) => input;
        const blacklist = new BlacklistSet([], makeBlacklistGame(), normalize);
        await method.prepare(target, false, [], normalize);
        const subDir = (mod: string) => (game.mergeMods === false ? mod : "");
        await method.activate(path.join(staging, "ModA"), "ModA", subDir("ModA"), blacklist);
        await method.activate(path.join(staging, "ModB"), "ModB", subDir("ModB"), blacklist);
        await method.finalize(game.id, target, staging);
        for (const [mod, file] of [
          ["ModA", "a.txt"],
          ["ModA", "Existing Folder/b.txt"],
          ["ModB", "New Folder/c.txt"],
        ]) {
          if (!fs.existsSync(path.join(target, subDir(mod), file))) {
            result.problems.push(`${label}: ${file} wasn't deployed`);
          }
        }
        await method.prePurge(staging);
        await method.purge(staging, target, game.id);
        await method.postPurge();
        if (JSON.stringify(snapshot(target)) !== JSON.stringify(before)) {
          const after = snapshot(target);
          const gone = before.filter((entry) => !after.includes(entry));
          const left = after.filter((entry) => !before.includes(entry));
          result.problems.push(`${label}: removing mods removed [${gone}] and left [${left}]`);
        }
        if (JSON.stringify(snapshot(staging)) !== JSON.stringify(staged)) {
          result.problems.push(`${label}: staged mods changed`);
        }
        fs.rmSync(path.join(target, "Existing Folder"), { recursive: true });
      } catch (err) {
        result.problems.push(`${modType || "mods"}: ${(err as Error).message}`);
        // or the next deployment waits for this one
        await method.cancel?.(game.id, gamePath, home);
      }
    }
  }
  return results;
}

describe.skipIf(process.platform === "win32" || entryPoints.length === 0)(
  "bundled games from finding them to removing their mods",
  () => {
    const results = {} as Record<Edition, Map<string, IResult>>;
    const placeholders = new Set<string>();
    let disk: { restore: () => void };
    beforeAll(async () => {
      disk = installDiskFS();
      results.Windows = await checkEdition("Windows", placeholders);
      vi.restoreAllMocks();
      results.Linux = await checkEdition("Linux", placeholders);
    }, 60_000);
    afterAll(() => {
      disk.restore();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      initGamePaths(() => undefined);
      fs.rmSync(root, { recursive: true, force: true });
    });

    const problems = (edition: Edition) =>
      [...results[edition]].flatMap(([id, result]) =>
        result.problems.map((problem) => `${id}: ${problem}`),
      );

    it("works for the Windows editions", () => {
      expect(results.Windows.size).toBe(82);
      expect(problems("Windows")).toEqual([]);
    });

    it("tells 7 Days to Die about its folder the way Windows spells it", () => {
      const settings = path.join(
        root,
        "Windows/.local/share/Steam/steamapps/compatdata/251570/pfx/drive_c/users/steamuser",
        "AppData/Roaming/7DaysToDie/launchersettings.json",
      );
      const { DefaultRunConfig } = JSON.parse(fs.readFileSync(settings, "utf8"));
      expect(DefaultRunConfig.AdditionalParameters).toBe(
        `-UserDataFolder="Z:${path.dirname(settings).replaceAll("/", "\\")}"`,
      );
    });

    it("works for the Linux editions, but for those with an unknown mod folder", () => {
      const refused = problems("Linux").filter((problem) =>
        UNSUPPORTED_LINUX.some((id) => problem.startsWith(`${id}: `)),
      );
      expect(refused).toEqual([
        "survivingmars: setup: Vortex doesn't know where the Linux edition looks for mods. " +
          "In Steam, choose a Proton version under Properties > Compatibility " +
          "to install the Windows edition.",
        "totalwarthreekingdoms: missing Three_Kingdoms.exe",
      ]);
      expect(problems("Linux").filter((problem) => !refused.includes(problem))).toEqual([]);
    });

    it("creates nothing in the home folder that doesn't belong there", () => {
      const known = [
        ".config",
        ".factorio",
        ".local",
        ".Prison Architect",
        "Documents",
        "Games",
        "staging",
      ];
      for (const edition of ["Windows", "Linux"]) {
        const names = fs.readdirSync(path.join(root, edition));
        expect(names.filter((name) => !known.includes(name))).toEqual([]);
      }
    });

    it("puts mods where the Linux editions look for them", () => {
      expect(results.Windows.get("7daystodie")?.modPaths[0]).toBe(
        "<prefix>/AppData/Roaming/7DaysToDie/Mods",
      );
      expect(results.Linux.get("nwnee")?.modPaths).toEqual(["~/.local/share/Neverwinter Nights"]);
      expect(results.Linux.get("kotor2")?.modPaths[0]).toBe("<game>/steamassets/Override");
      expect(results.Windows.get("kotor2")?.modPaths[0]).toBe("<game>/override");
    });

    it("is what the documentation says", async () => {
      await expect(describeResults(results, [...placeholders].sort())).toMatchFileSnapshot(
        path.resolve(__dirname, "../../../../../../docs/linux-game-support.md"),
      );
    });
  },
);
