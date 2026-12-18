import { existsSync, readdirSync } from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { load as parseYaml } from "js-yaml";

import { resolveExistingPath } from "../caseTolerantFs";
import getVortexPath from "../getVortexPath";
import {
  expandHome,
  type ILauncherInstall,
  isFolder,
  readLauncherData,
  readLauncherFile,
} from "./launcherInstall";

export interface ILutrisDirs {
  /** holds the database */
  data: string;
  /** holds the settings of each game */
  config: string;
}

/** Lutris' names for the stores Vortex looks games up in */
const STORES: Record<string, string> = {
  gog: "gog",
  egs: "epic",
};

/** Lutris' names for Wine versions it didn't install itself, from its wine.py */
const SYSTEM_WINE: Record<string, string> = {
  system: "wine",
  "winehq-devel": "/opt/wine-devel/bin/wine",
  "winehq-staging": "/opt/wine-staging/bin/wine",
  "wine-development": "/usr/lib/wine-development/wine",
};

const DEFAULT_VERSION = "ge-proton";

/** Lutris may be writing to the database; this blocks the window, so not for long */
const BUSY_TIMEOUT_MS = 250;

/** Found at the top of a game's folder: from GOG, Epic, and EA */
const TOP_FOLDER_MARKER = /^(goggame-\d+\.info|\.egstore|__Installer)$/i;

function listFolder(folder: string): string[] {
  try {
    return readdirSync(folder);
  } catch {
    // gone, or one we may only pass through
    return [];
  }
}

function findGameFolder(programPath: string, prefix: string | undefined): string {
  const programFolder = path.dirname(programPath);
  const stopAt = prefix !== undefined ? path.join(prefix, "drive_c") : path.parse(programPath).root;
  for (
    let current = programFolder;
    current !== stopAt && current !== path.dirname(current);
    current = path.dirname(current)
  ) {
    if (listFolder(current).some((name) => TOP_FOLDER_MARKER.test(name))) {
      return current;
    }
  }
  return programFolder;
}

function lutrisDirs(): ILutrisDirs[] {
  const home = getVortexPath("home");
  const flatpak = path.join(home, ".var", "app", "net.lutris.Lutris");
  const candidates = [
    {
      data: path.join(process.env.XDG_DATA_HOME || path.join(home, ".local", "share"), "lutris"),
      config: path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "lutris"),
    },
    { data: path.join(flatpak, "data", "lutris"), config: path.join(flatpak, "config", "lutris") },
  ];
  // newer versions keep the settings with the data
  return candidates.map(({ data, config }) => ({ data, config: isFolder(config) ? config : data }));
}

function readRows(databasePath: string): any[] {
  const rows = readLauncherData(databasePath, () => {
    const database = new DatabaseSync(databasePath, { readOnly: true, timeout: BUSY_TIMEOUT_MS });
    try {
      return database
        .prepare(
          "SELECT id, name, slug, runner, directory, configpath, service, service_id " +
            "FROM games WHERE installed = 1 AND runner IN ('wine', 'linux') ORDER BY id",
        )
        .all();
    } finally {
      database.close();
    }
  });
  return rows ?? [];
}

/** The folder Lutris keeps its Wine versions in, which can be changed in its settings */
function readRunnerDir({ data, config }: ILutrisDirs): string {
  const custom = readLauncherFile(
    path.join(config, "lutris.conf"),
    (text) => /^\s*runner_dir\s*=\s*(.+?)\s*$/m.exec(text)?.[1],
  );
  return typeof custom === "string" ? expandHome(custom) : path.join(data, "runners");
}

/** The same choice Lutris makes: the game's version, the one for all games, or the default. */
function findWineRunner(dirs: ILutrisDirs, gameFile: any): ILauncherInstall["runner"] {
  const shared = readLauncherFile(path.join(dirs.config, "runners", "wine.yml"), parseYaml)?.wine;
  const version = String(gameFile?.wine?.version || shared?.version || DEFAULT_VERSION);
  if (version === "custom") {
    const bin = gameFile?.wine?.custom_wine_path ?? shared?.custom_wine_path;
    return typeof bin === "string" ? { type: "wine", bin: expandHome(bin) } : undefined;
  }
  if (SYSTEM_WINE[version] !== undefined) {
    return { type: "wine", bin: SYSTEM_WINE[version] };
  }
  const bin = path.join(readRunnerDir(dirs), "wine", version, "bin", "wine");
  if (existsSync(bin)) {
    return { type: "wine", bin };
  }
  return /proton/i.test(version) ? { type: "wine", bin: "umu-run" } : undefined;
}

const isPrefix = (folder: string) =>
  isFolder(path.join(folder, "drive_c")) && existsSync(path.join(folder, "user.reg"));

/** Where Lutris looks for a prefix if none is set; without any, Wine uses its own default. */
function findPrefixOf(program: string | undefined): string {
  for (
    let current = path.dirname(program ?? "/");
    current !== path.dirname(current);
    current = path.dirname(current)
  ) {
    const found = [current, path.join(current, "prefix"), path.join(current, "pfx")].find(isPrefix);
    if (found !== undefined) {
      return found;
    }
  }
  return path.join(getVortexPath("home"), ".wine");
}

/** Relative programs belong to the game's directory, though some only fit the prefix. */
function findProgram(exe: unknown, folders: unknown[]): string | undefined {
  if (typeof exe !== "string" || exe === "") {
    return undefined;
  }
  const candidates = folders
    .filter((folder) => typeof folder === "string" && folder !== "")
    .map((folder: string) => resolveExistingPath(path.resolve(folder, expandHome(exe))));
  return (
    candidates.find((candidate) => isFolder(path.dirname(candidate))) ??
    candidates[0] ??
    (path.isAbsolute(expandHome(exe)) ? resolveExistingPath(expandHome(exe)) : undefined)
  );
}

function toInstall(dirs: ILutrisDirs, row: any): ILauncherInstall | undefined {
  const windows = row.runner === "wine";
  const file = readLauncherFile(
    path.join(dirs.config, "games", `${row.configpath}.yml`),
    parseYaml,
  );
  const settings = file?.game;
  const store = STORES[row.service];
  const ownPrefix =
    typeof settings?.prefix === "string" && settings.prefix !== ""
      ? expandHome(settings.prefix)
      : undefined;
  const program = findProgram(settings?.exe, [row.directory, ownPrefix]);
  const prefix = windows ? (ownPrefix ?? findPrefixOf(program)) : undefined;

  let gamePath: string | undefined;
  if (program !== undefined && isFolder(path.dirname(program))) {
    gamePath = findGameFolder(program, prefix);
  } else if (isFolder(row.directory) && !isFolder(path.join(row.directory, "drive_c"))) {
    // a directory with a drive_c is the prefix, and the game in it is gone
    gamePath = row.directory;
  }
  if (gamePath === undefined) {
    return undefined;
  }
  return {
    launcher: "lutris",
    store: store ?? "lutris",
    appid: String(store !== undefined ? row.service_id : row.slug),
    name: String(row.name),
    gamePath,
    executable: program !== undefined ? path.relative(gamePath, program) : undefined,
    windows,
    prefixPath: prefix,
    runner: windows ? findWineRunner(dirs, file) : undefined,
    launchUrl: `lutris:rungameid/${row.id}`,
  };
}

/** The games installed with Lutris, from any store or added by hand. */
export function readLutrisLibrary(dirs: ILutrisDirs[] = lutrisDirs()): ILauncherInstall[] {
  return dirs
    .flatMap(({ data, config }) =>
      readRows(path.join(data, "pga.db")).map((row) => toInstall({ data, config }, row)),
    )
    .filter((install) => install !== undefined);
}
