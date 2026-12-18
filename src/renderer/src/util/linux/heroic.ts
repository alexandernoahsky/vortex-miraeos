import * as path from "node:path";

import getVortexPath from "../getVortexPath";
import { expandHome, type ILauncherInstall, isFolder, readLauncherFile } from "./launcherInstall";

const readJson = (filePath: string) => readLauncherFile(filePath, JSON.parse);

function heroicConfigDirs(): string[] {
  const home = getVortexPath("home");
  return [
    path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "heroic"),
    path.join(home, ".var", "app", "com.heroicgameslauncher.hgl", "config", "heroic"),
  ];
}

/** The Wine settings of a game: its own, or else the default ones. */
function readWineSettings(
  configDir: string,
  appName: string,
): Pick<ILauncherInstall, "prefixPath" | "runner"> {
  const own = readJson(path.join(configDir, "GamesConfig", `${appName}.json`))?.[appName];
  const defaults = readJson(path.join(configDir, "config.json"))?.defaultSettings;
  const winePrefix = own?.winePrefix || defaults?.winePrefix;
  const wine = own?.wineVersion ?? defaults?.wineVersion;
  const type = wine?.type === "proton" ? "proton" : "wine";
  const prefix =
    typeof winePrefix === "string" && winePrefix !== ""
      ? expandHome(winePrefix)
      : path.join(getVortexPath("home"), "Games", "Heroic", "Prefixes", "shared");
  return {
    prefixPath: type === "proton" ? path.join(prefix, "pfx") : prefix,
    runner: typeof wine?.bin === "string" ? { type, bin: wine.bin } : undefined,
  };
}

function makeInstall(
  configDir: string,
  store: "gog" | "epic",
  appName: unknown,
  entry: any,
  title: unknown,
): ILauncherInstall | undefined {
  if (typeof appName !== "string" || entry?.is_dlc === true || !isFolder(entry?.install_path)) {
    return undefined;
  }
  const windows = String(entry.platform ?? "windows")
    .toLowerCase()
    .startsWith("win");
  return {
    launcher: "heroic",
    store,
    appid: appName,
    name: typeof title === "string" ? title : path.basename(entry.install_path),
    gamePath: entry.install_path,
    executable: entry.executable || undefined,
    windows,
    ...(windows ? readWineSettings(configDir, appName) : {}),
    launchUrl: `heroic://launch/${store === "gog" ? "gog" : "legendary"}/${appName}`,
  };
}

function readGog(configDir: string): Array<ILauncherInstall | undefined> {
  const installed = readJson(path.join(configDir, "gog_store", "installed.json"))?.installed;
  if (!Array.isArray(installed)) {
    return [];
  }
  const library = readJson(path.join(configDir, "store_cache", "gog_library.json"))?.games;
  const titles = new Map(
    (Array.isArray(library) ? library : []).map((game) => [game?.app_name, game?.title]),
  );
  return installed.map((entry) =>
    makeInstall(configDir, "gog", entry?.appName, entry, titles.get(entry?.appName)),
  );
}

function readEpic(configDir: string): Array<ILauncherInstall | undefined> {
  const legendary = path.join(configDir, "legendaryConfig", "legendary");
  const installed = readJson(path.join(legendary, "installed.json")) ?? {};
  return Object.entries<any>(installed).map(([appName, entry]) => {
    const install = makeInstall(configDir, "epic", appName, entry, entry?.title);
    if (install === undefined) {
      return undefined;
    }
    const metadata = readJson(path.join(legendary, "metadata", `${appName}.json`))?.metadata;
    return { ...install, catalogItemId: metadata?.id, catalogNamespace: metadata?.namespace };
  });
}

/** The GOG and Epic games installed with the Heroic Games Launcher. */
export function readHeroicLibrary(configDirs: string[] = heroicConfigDirs()): ILauncherInstall[] {
  return configDirs
    .flatMap((configDir) => [...readGog(configDir), ...readEpic(configDir)])
    .filter((install) => install !== undefined);
}
