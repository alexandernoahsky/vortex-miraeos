import type { Dirent } from "node:fs";
import { readdir, rename, rmdir } from "node:fs/promises";
import * as path from "node:path";

import type { IGame } from "../../../types/IGame";
import { INI_TWEAKS_PATH } from "../../collections/constants";

/** Whether the installed game is a Windows build, to which paths are case-insensitive. */
export function isWindowsGame(game: IGame | undefined, discoveryPath: string | undefined): boolean {
  if (!game || !discoveryPath) {
    return false;
  }
  try {
    return game.executable(discoveryPath).toLowerCase().endsWith(".exe");
  } catch {
    return false;
  }
}

/** Sorted, so a capitalized spelling wins over a lower case one and the result is stable. */
async function listSorted(dir: string): Promise<Dirent[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// a file and a folder of the same name can't be merged, so they never count as the same entry
const entryKey = (entry: Dirent) =>
  `${entry.isDirectory() ? "d" : "f"}:${entry.name.toLowerCase()}`;

/** Move everything from one folder into another; on a clash the moved file wins. */
async function mergeInto(source: string, target: string): Promise<void> {
  const existing = new Map((await listSorted(target)).map((entry) => [entry.name, entry]));
  for (const entry of await listSorted(source)) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory() && existing.get(entry.name)?.isDirectory()) {
      await mergeInto(from, to);
    } else {
      // rename refuses to put a file over a folder or the reverse, which keeps both
      await rename(from, to);
    }
  }
  await rmdir(source);
}

/**
 * Give every entry below modDir one spelling: the one the first of the reference folders
 * uses, or else the first one inside the mod itself. Names in `fixed`, by entry key, keep that
 * spelling at the top level regardless. Returns the number of entries renamed.
 */
async function unify(
  modDir: string,
  references: string[],
  fixed: ReadonlyMap<string, string> = new Map(),
): Promise<number> {
  const spelling = new Map(fixed);
  const refEntries = await Promise.all(
    references.map(async (dir) => ({ dir, entries: await listSorted(dir).catch(() => []) })),
  );
  for (const { entries } of refEntries) {
    for (const entry of entries) {
      const key = entryKey(entry);
      if (!spelling.has(key)) {
        spelling.set(key, entry.name);
      }
    }
  }

  let renamed = 0;
  const own = await listSorted(modDir);
  const present = new Set(own.map((entry) => entry.name));
  const ownTypes = new Map(own.map((entry) => [entry.name, entry.isDirectory()]));
  const folders = new Map<string, string>();
  for (const entry of own) {
    const key = entryKey(entry);
    let name = spelling.get(key) ?? entry.name;
    if (name !== entry.name) {
      const from = path.join(modDir, entry.name);
      const to = path.join(modDir, name);
      if (present.has(name) && ownTypes.get(name) !== entry.isDirectory()) {
        // the spelling is taken by an entry of the other kind
        name = entry.name;
      } else {
        if (entry.isDirectory() && present.has(name)) {
          await mergeInto(from, to);
        } else {
          await rename(from, to);
        }
        present.add(name);
        ownTypes.set(name, entry.isDirectory());
        ++renamed;
      }
    }
    if (!spelling.has(key)) {
      spelling.set(key, name);
    }
    if (entry.isDirectory()) {
      folders.set(key, name);
    }
  }

  for (const [key, name] of folders) {
    const nested = refEntries.flatMap(({ dir, entries }) =>
      entries.filter((entry) => entryKey(entry) === key).map((entry) => path.join(dir, entry.name)),
    );
    renamed += await unify(path.join(modDir, name), nested);
  }
  return renamed;
}

/**
 * Wine and Proton look into only one of several folders whose names differ by case, so on a
 * case-sensitive disk a mod has to use the spelling that is already there. References are the
 * folders to agree with, most important first: the deployment target, then other staged mods.
 */
export function normalizeModDirectoryCase(
  modDir: string,
  ...references: string[]
): Promise<number> {
  return unify(modDir, references);
}

/** Mods already aligned in this session, by staging folder, and the alignment now running there */
const aligned = new Map<string, Set<string>>();
const pending = new Map<string, Promise<unknown>>();

/**
 * Make a freshly extracted mod agree with the game's folders and the mods installed before it.
 * Returns the number of entries renamed; does nothing for native games.
 *
 * Mods install in parallel, so alignments within a staging folder take turns and only compare
 * with finished mods: installedDirs and the ones aligned earlier. A mod still being extracted
 * hasn't settled on a spelling yet.
 */
export async function alignInstalledMod(
  modDir: string,
  game: IGame | undefined,
  discoveryPath: string | undefined,
  modType: string,
  installedDirs: string[],
): Promise<number> {
  if (process.platform === "win32" || !isWindowsGame(game, discoveryPath)) {
    return 0;
  }
  const modPaths = game.getModPaths(discoveryPath);
  const deployTarget = modPaths[modType] ?? modPaths[""];
  const stagingDir = path.dirname(modDir);
  const finished = aligned.get(stagingDir) ?? new Set<string>();
  aligned.set(stagingDir, finished);

  const align = async () => {
    finished.delete(modDir);
    const others = new Set([...installedDirs, ...finished]);
    others.delete(modDir);
    const renamed = await unify(
      modDir,
      [deployTarget, ...others],
      new Map([[`d:${INI_TWEAKS_PATH.toLowerCase()}`, INI_TWEAKS_PATH]]),
    );
    finished.add(modDir);
    return renamed;
  };
  const previous = pending.get(stagingDir) ?? Promise.resolve();
  const current = previous.then(align, align);
  pending.set(stagingDir, current);
  return current;
}
