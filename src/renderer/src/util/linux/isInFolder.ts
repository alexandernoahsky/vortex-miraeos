import * as path from "node:path";

/** Whether a path is a folder or something in it */
export function isInFolder(folder: string, input: string): boolean {
  const relPath = path.relative(folder, input);
  return relPath !== ".." && !relPath.startsWith(`..${path.sep}`) && !path.isAbsolute(relPath);
}
