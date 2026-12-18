import * as fs from "node:fs";
import * as path from "node:path";

import { getErrorCode } from "@vortex/shared";

import { isInFolder } from "../../../util/linux/isInFolder";

interface IFolderEntry {
  type: "folder" | "file" | "link";
  size: number;
  modified: number;
  link?: string;
}

/** What is in a folder, by relative path; folders come before what is in them */
export type FolderContent = Map<string, IFolderEntry>;

/** `ignored` is the name of a file at the top that isn't part of the content. */
export async function readFolder(basePath: string, ignored: string): Promise<FolderContent> {
  const content: FolderContent = new Map();
  const read = async (folder: string) => {
    for (const name of await fs.promises.readdir(path.join(basePath, folder))) {
      const relPath = path.join(folder, name);
      if (relPath === ignored) {
        continue;
      }
      const fullPath = path.join(basePath, relPath);
      const stats = await fs.promises.lstat(fullPath);
      if (stats.isDirectory()) {
        content.set(relPath, { type: "folder", size: 0, modified: 0 });
        await read(relPath);
      } else if (stats.isSymbolicLink()) {
        const link = await fs.promises.readlink(fullPath);
        content.set(relPath, { type: "link", size: 0, modified: 0, link });
      } else {
        content.set(relPath, { type: "file", size: stats.size, modified: stats.mtimeMs });
      }
    }
  };
  await read("");
  return content;
}

const isSame = (lhs: IFolderEntry | undefined, rhs: IFolderEntry | undefined) =>
  lhs?.type === rhs?.type &&
  lhs?.size === rhs?.size &&
  lhs?.modified === rhs?.modified &&
  lhs?.link === rhs?.link;

export function isSameContent(lhs: FolderContent, rhs: FolderContent): boolean {
  return (
    lhs.size === rhs.size && [...lhs].every(([relPath, entry]) => isSame(entry, rhs.get(relPath)))
  );
}

/** Whether everything in `part` is in `whole` too. Dates may be rounded by the file system. */
export function isPartOf(part: FolderContent, whole: FolderContent): boolean {
  return [...part].every(([relPath, entry]) => {
    const other = whole.get(relPath);
    return (
      other?.type === entry.type &&
      other.size === entry.size &&
      other.link === entry.link &&
      Math.abs(other.modified - entry.modified) < 2000
    );
  });
}

/** Links by a relative path to something outside of the folder, which break if it is moved */
export function hasOutwardLinks(basePath: string, content: FolderContent): boolean {
  return [...content].some(
    ([relPath, { link }]) =>
      link !== undefined &&
      !path.isAbsolute(link) &&
      !isInFolder(basePath, path.resolve(basePath, path.dirname(relPath), link)),
  );
}

/** Make the copy match `wanted`, given that it matched `present` before. */
export async function updateCopy(
  source: string,
  target: string,
  wanted: FolderContent,
  present: FolderContent,
): Promise<void> {
  for (const relPath of [...present.keys()].reverse()) {
    if (!isSame(present.get(relPath), wanted.get(relPath))) {
      await fs.promises.rm(path.join(target, relPath), { recursive: true, force: true });
    }
  }
  for (const [relPath, entry] of wanted) {
    if (isSame(entry, present.get(relPath))) {
      continue;
    }
    const targetPath = path.join(target, relPath);
    if (entry.type === "folder") {
      await fs.promises.mkdir(targetPath, { recursive: true });
    } else if (entry.type === "link") {
      await fs.promises.symlink(entry.link, targetPath);
    } else {
      // never replaces a file, as on drives that take "a" and "A" for the same one
      await fs.promises.copyFile(
        path.join(source, relPath),
        targetPath,
        fs.constants.COPYFILE_EXCL,
      );
      const modified = entry.modified / 1000;
      await fs.promises.utimes(targetPath, modified, modified);
    }
  }
}

/** Remove the content from a folder, but nothing that has been added or changed since. */
export async function removeContent(basePath: string, content: FolderContent): Promise<void> {
  for (const [relPath, entry] of [...content].reverse()) {
    const fullPath = path.join(basePath, relPath);
    try {
      if (entry.type === "folder") {
        await fs.promises.rmdir(fullPath);
        continue;
      }
      const stats = await fs.promises.lstat(fullPath);
      const unchanged =
        entry.type === "link"
          ? stats.isSymbolicLink()
          : stats.isFile() && stats.size === entry.size && stats.mtimeMs === entry.modified;
      if (unchanged) {
        await fs.promises.unlink(fullPath);
      }
    } catch (err) {
      if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(getErrorCode(err))) {
        throw err;
      }
    }
  }
}
