import { getLauncherInstalls } from "./launcherLibrary";
import { readWineRegistry } from "./wineRegistry";

export interface IInstalledApp {
  appid: string;
  gamePath: string;
}

interface IRegistryValue {
  type: "REG_SZ";
  value: string;
}

interface IRegistryRead {
  RegGetValue: (hive: string, key: string, name: string) => IRegistryValue;
}

/** The folder Steam or GOG registers for a game, from what is in the launchers' libraries */
function findInLibraries(
  key: string,
  name: string,
  steamApps: IInstalledApp[],
): string | undefined {
  const steamId = /\\Steam App (\d+)$/i.exec(key)?.[1];
  if (steamId !== undefined && name.toLowerCase() === "installlocation") {
    return steamApps.find((app) => app.appid === steamId)?.gamePath;
  }
  const gogId = /\\GOG\.com\\Games\\(\d+)$/i.exec(key)?.[1];
  if (gogId !== undefined && name.toLowerCase() === "path") {
    return getLauncherInstalls().find(({ store, appid }) => store === "gog" && appid === gogId)
      ?.gamePath;
  }
  return undefined;
}

/**
 * Game extensions find some games through the Windows registry. There is none on Linux, so
 * answer from the launchers' libraries, or else from the registry Wine keeps for the games
 * installed with Heroic or Lutris. Anything else is not found, like a missing key on Windows.
 */
export function withLinuxRegistry<T extends object>(
  winapi: T,
  getInstalled: () => IInstalledApp[],
): T & IRegistryRead {
  return {
    ...winapi,
    RegGetValue: (hive, key, name) => {
      const prefixes = new Set(getLauncherInstalls().map(({ prefixPath }) => prefixPath));
      const value =
        findInLibraries(String(key), String(name), getInstalled()) ??
        [...prefixes]
          .filter((prefixPath) => prefixPath !== undefined)
          .map((prefixPath) =>
            readWineRegistry(prefixPath, String(hive), String(key), String(name)),
          )
          .find((candidate) => candidate !== undefined);
      if (value === undefined) {
        throw Object.assign(new Error(`Registry key not found: ${key}`), { code: "ENOENT" });
      }
      return { type: "REG_SZ", value };
    },
  };
}
