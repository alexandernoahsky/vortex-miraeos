import * as path from "node:path";

import type { IExtensionApi } from "../../types/IExtensionContext";
import { GameEntryNotFound } from "../../types/IGameStore";
import type { IGameStore, IGameStoreSnapshot } from "../../types/IGameStore";
import type { IGameStoreEntry } from "../../types/IGameStoreEntry";
import type { ILauncherInstall } from "./launcherInstall";
import {
  findLauncherMatch,
  getLauncherInstalls,
  reloadLauncherLibrary,
  URL_OPENER,
} from "./launcherLibrary";

/**
 * A store without a program of its own on Linux, such as GOG. Its games are the ones that
 * Heroic or Lutris installed from it, and they are started through that launcher.
 */
export class LauncherStore implements IGameStore {
  public readonly id: string;
  public readonly name: string;
  public readonly priority: number;

  #snapshot: IGameStoreSnapshot = { entries: [], isInstalled: false };

  constructor(id: string, name: string, priority: number) {
    this.id = id;
    this.name = name;
    this.priority = priority;
  }

  public allGames(): Promise<IGameStoreEntry[]> {
    return Promise.resolve(this.#snapshot.entries);
  }

  public snapshot(): IGameStoreSnapshot {
    return this.#snapshot;
  }

  public reloadGames(): Promise<void> {
    const entries = reloadLauncherLibrary()
      .filter((install) => install.store === this.id)
      .map((install) => this.toEntry(install));
    this.#snapshot = { entries, isInstalled: entries.length > 0 };
    return Promise.resolve();
  }

  public findByAppId(appId: string | string[]): Promise<IGameStoreEntry> {
    const ids = Array.isArray(appId) ? appId : [appId];
    return this.find((entry) => ids.includes(entry.appid), ids.join(", "));
  }

  public findByName(namePattern: string): Promise<IGameStoreEntry> {
    const pattern = new RegExp(`^${namePattern}$`);
    return this.find((entry) => pattern.test(entry.name), namePattern);
  }

  public getGameStorePath(): Promise<string | undefined> {
    return Promise.resolve(undefined);
  }

  public isGameStoreInstalled(): Promise<boolean> {
    return Promise.resolve(this.#snapshot.isInstalled);
  }

  public async identifyGame(
    gamePath: string,
    fallback: (gamePath: string) => PromiseLike<boolean>,
  ): Promise<boolean> {
    return (
      this.#snapshot.entries.some((entry) => entry.gamePath === gamePath) ||
      (await fallback(gamePath))
    );
  }

  /** Takes the id of the game or its folder, as extensions may pass either. */
  public async launchGame(appInfo: any, api?: IExtensionApi): Promise<void> {
    const wanted = String(appInfo?.appId ?? appInfo);
    const install = path.isAbsolute(wanted)
      ? findLauncherMatch(wanted)?.install
      : getLauncherInstalls().find((iter) => iter.store === this.id && iter.appid === wanted);
    if (install === undefined) {
      throw new GameEntryNotFound(wanted, this.id);
    }
    // not opened as a URL directly, as that wouldn't offer to deploy mods first
    await api?.runExecutable(URL_OPENER, [install.launchUrl], {
      cwd: install.gamePath,
      suggestDeploy: true,
    });
  }

  private find(
    matches: (entry: IGameStoreEntry) => boolean,
    wanted: string,
  ): Promise<IGameStoreEntry> {
    const entry = this.#snapshot.entries.find(matches);
    return entry !== undefined
      ? Promise.resolve(entry)
      : Promise.reject(new GameEntryNotFound(wanted, this.id));
  }

  private toEntry(install: ILauncherInstall): IGameStoreEntry {
    const { appid, name, gamePath, catalogItemId, catalogNamespace } = install;
    return {
      gameStoreId: this.id,
      appid,
      name,
      gamePath,
      // the Epic store's entries have these in addition
      ...(catalogItemId !== undefined ? { catalogItemId, catalogNamespace } : {}),
    };
  }
}
