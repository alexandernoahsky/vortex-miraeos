import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";

import { getErrorMessageOrDefault } from "@vortex/shared";

import { startActivity, stopActivity } from "../../../actions/session";
import { flushPendingDiffsSync } from "../../../store/persistDiffMiddleware";
import type { IExtensionApi } from "../../../types/IExtensionContext";
import { InsufficientDiskSpace, ProcessCanceled } from "../../../util/CustomErrors";
import { log } from "../../../util/log";
import { testPathTransfer } from "../../../util/transferPath";
import { suggestStagingPath } from "../../gamemode_management/util/discovery";
import { setInstallPath } from "../actions/settings";
import { installPathForGame, modPathsForGame } from "../selectors";
import { STAGING_DIR_TAG, writeStagingTag } from "../stagingDirectory";
import { readOwnManifest } from "./activationStore";
import {
  type FolderContent,
  hasOutwardLinks,
  isPartOf,
  isSameContent,
  readFolder,
  removeContent,
  updateCopy,
} from "./copyFolder";
import { resolveInstallPath } from "./getInstallPath";

const NOTIFICATION_ID = "moving-mods-to-game-drive";
const ACTIVITY = "moving";
/** How long a mod may take to install before the move gives up on it */
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;

/** Whether files may be deployed from the folder; if that can't be told, they count as deployed. */
async function mayBeDeployed(api: IExtensionApi, gameId: string, source: string): Promise<boolean> {
  for (const [modType, modPath] of Object.entries(modPathsForGame(api.getState(), gameId))) {
    if (!modPath) {
      continue;
    }
    const read = await readOwnManifest(api, modType, modPath, source);
    if (read.kind === "read" && read.manifest.files.length === 0) {
      continue;
    }
    // the mod folder has a backup of the list for when the one in the game is lost
    const typeTag = modType !== "" ? `${modType}.` : "";
    const hasBackup = ["json", "msgpack"].some((format) =>
      fs.existsSync(path.join(source, `vortex.deployment.${typeTag}${format}`)),
    );
    if (read.kind !== "missing" || hasBackup) {
      return true;
    }
  }
  return false;
}

async function isOurs(api: IExtensionApi, folder: string): Promise<boolean> {
  try {
    const tag = JSON.parse(await fs.promises.readFile(path.join(folder, STAGING_DIR_TAG), "utf8"));
    return tag.instance === api.getState().app.instanceId;
  } catch {
    return false;
  }
}

/** Whether the folder can be replaced: it is missing, empty, or a copy whose use wasn't saved */
async function isReplaceable(
  api: IExtensionApi,
  target: string,
  content: FolderContent,
): Promise<boolean> {
  if (!fs.existsSync(target)) {
    return true;
  }
  const present = await readFolder(target, STAGING_DIR_TAG);
  return (
    (present.size === 0 && (await fs.promises.readdir(target)).length === 0) ||
    ((await isOurs(api, target)) && isPartOf(present, content))
  );
}

/** Hard links are the reason to move, and not every drive has them. */
async function supportsHardlinks(folder: string): Promise<boolean> {
  const file = path.join(folder, STAGING_DIR_TAG);
  const link = `${file}.link`;
  try {
    await fs.promises.link(file, link);
    await fs.promises.unlink(link);
    return true;
  } catch {
    return false;
  }
}

const isInstalling = (api: IExtensionApi, gameId: string) => {
  const state = api.getState();
  return (
    (state.session?.base?.activity?.["mods"] ?? []).some((name) => name !== ACTIVITY) ||
    Object.values(state.persistent.mods[gameId] ?? {}).some((mod) => mod.state !== "installed")
  );
};

async function waitForInstalls(api: IExtensionApi, gameId: string): Promise<void> {
  const start = Date.now();
  while (isInstalling(api, gameId)) {
    if (Date.now() - start > INSTALL_TIMEOUT_MS) {
      throw new ProcessCanceled("Another mod is still being installed.");
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

/** Copy until nothing has changed meanwhile, then check the copy. Returns what was copied. */
async function makeCopy(
  api: IExtensionApi,
  gameId: string,
  source: string,
  copy: string,
): Promise<FolderContent> {
  let copied: FolderContent = new Map();
  for (;;) {
    await waitForInstalls(api, gameId);
    const wanted = await readFolder(source, STAGING_DIR_TAG);
    await updateCopy(source, copy, wanted, copied);
    copied = wanted;
    // a crash or a drive pulled out must not leave us with files that were never written
    await promisify(execFile)("sync", ["-f", copy]);
    const result = await readFolder(copy, STAGING_DIR_TAG);
    const now = await readFolder(source, STAGING_DIR_TAG);
    if (!isInstalling(api, gameId) && isSameContent(now, copied)) {
      if (result.size !== copied.size || !isPartOf(copied, result)) {
        throw new Error("The copy isn't complete.");
      }
      return copied;
    }
  }
}

const running = new Map<string, Promise<string | undefined>>();

/**
 * Move a game's mods to the drive the game is on, for mods that can't be deployed from where they
 * are. Only if nothing is deployed yet, and not out of a folder the user chose unless they asked.
 * Asked again during a move, it returns the result of that one.
 * @returns the new folder, or undefined if the mods stay where they are
 */
export function moveStagingToGameDrive(
  api: IExtensionApi,
  gameId: string,
  options: { evenIfChosen?: boolean } = {},
): Promise<string | undefined> {
  let move = running.get(gameId);
  if (move === undefined) {
    move = moveStaging(api, gameId, options.evenIfChosen === true).finally(() =>
      running.delete(gameId),
    );
    running.set(gameId, move);
  }
  return move;
}

async function moveStaging(
  api: IExtensionApi,
  gameId: string,
  evenIfChosen: boolean,
): Promise<string | undefined> {
  const state = api.getState();
  const gamePath = state.settings.gameMode.discovered[gameId]?.path;
  if (
    process.platform === "win32" ||
    gamePath === undefined ||
    modPathsForGame(state, gameId) === undefined ||
    (state.settings.mods.installPath[gameId] !== undefined && !evenIfChosen) ||
    isInstalling(api, gameId)
  ) {
    return undefined;
  }

  const source = installPathForGame(state, gameId);
  let copy: string | undefined;
  let notified = false;
  try {
    if (!fs.existsSync(source) || fs.statSync(source).dev === fs.statSync(gamePath).dev) {
      return undefined;
    }
    const target = resolveInstallPath(await suggestStagingPath(api, gameId), gameId);
    const content = await readFolder(source, STAGING_DIR_TAG);
    const copyPath = `${target}.moving`;
    if (
      target === source ||
      hasOutwardLinks(source, content) ||
      (await mayBeDeployed(api, gameId, source)) ||
      !(await isReplaceable(api, target, content)) ||
      // left by a move that was interrupted
      (fs.existsSync(copyPath) && !(await isOurs(api, copyPath)))
    ) {
      return undefined;
    }

    log("info", "moving mods to the drive of the game", { source, target });
    notified = true;
    api.store.dispatch(startActivity("mods", ACTIVITY));
    api.sendNotification({
      id: NOTIFICATION_ID,
      type: "activity",
      message: "Moving your mods to the drive the game is on",
    });
    copy = copyPath;
    await fs.promises.rm(copy, { recursive: true, force: true });
    await fs.promises.rm(target, { recursive: true, force: true });
    await fs.promises.mkdir(copy, { recursive: true });
    await writeStagingTag(api, path.join(copy, STAGING_DIR_TAG), gameId);
    if (!(await supportsHardlinks(copy))) {
      return undefined;
    }
    await testPathTransfer(source, target);
    const copied = await makeCopy(api, gameId, source, copy);
    if (
      installPathForGame(api.getState(), gameId) !== source ||
      (await mayBeDeployed(api, gameId, source))
    ) {
      return undefined;
    }

    fs.renameSync(copy, target);
    copy = undefined;
    api.store.dispatch(setInstallPath(gameId, target));
    // the old folder may only go once Vortex will remember the new one
    flushPendingDiffsSync();
    await removeSource(source, copied);
    return target;
  } catch (err) {
    log("warn", "failed to move mods to the drive of the game", {
      source,
      error: getErrorMessageOrDefault(err),
    });
    api.sendNotification({
      id: `${NOTIFICATION_ID}-failed`,
      type: "warning",
      title: "Your mods couldn't be moved to the drive the game is on",
      message:
        err instanceof InsufficientDiskSpace
          ? "There isn't enough free space on that drive."
          : getErrorMessageOrDefault(err),
    });
    return undefined;
  } finally {
    if (copy !== undefined) {
      await fs.promises
        .rm(copy, { recursive: true, force: true })
        .catch((err: unknown) =>
          log("warn", "failed to remove an unfinished copy", getErrorMessageOrDefault(err)),
        );
    }
    if (notified) {
      api.store.dispatch(stopActivity("mods", ACTIVITY));
      api.dismissNotification(NOTIFICATION_ID);
    }
  }
}

/** The move is done by now, so a failure only costs space. */
async function removeSource(source: string, copied: FolderContent): Promise<void> {
  try {
    await removeContent(source, copied);
    const left = await fs.promises.readdir(source);
    if (left.every((name) => name === STAGING_DIR_TAG)) {
      await fs.promises.rm(path.join(source, STAGING_DIR_TAG), { force: true });
      await fs.promises.rmdir(source);
    }
  } catch (err) {
    log("warn", "failed to remove the previous mod folder", {
      source,
      error: getErrorMessageOrDefault(err),
    });
  }
}
