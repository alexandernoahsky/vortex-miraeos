import { existsSync, readdirSync, statSync } from "node:fs";
import * as path from "node:path";

type FolderListing = Map<string, string[]>;

/** Extensions probe for many files in a row, and mod folders can hold thousands */
const listings = new Map<string, { changed: number; listing: FolderListing }>();
const MAX_LISTINGS = 50;
/** a change this recent may be followed by another one with the same timestamp */
const TIMESTAMP_MARGIN_MS = 50;

/** The name in a folder that only differs in case, the exact one if there is one. */
function findName(folder: string, name: string): string | undefined {
  const lower = name.toLowerCase();
  const pick = (names: string[]) => (names.includes(name) ? name : names.sort()[0]);
  try {
    // unlike the time of modification, programs can't set this one
    const changed = statSync(folder).ctimeMs;
    const known = listings.get(folder);
    if (known?.changed === changed) {
      return pick(known.listing.get(lower) ?? []);
    }
    listings.delete(folder);
    const all = readdirSync(folder);
    if (Date.now() - changed <= TIMESTAMP_MARGIN_MS) {
      return pick(
        all.filter((iter) => iter.length === name.length && iter.toLowerCase() === lower),
      );
    }

    const listing: FolderListing = new Map();
    for (const iter of all) {
      const key = iter.toLowerCase();
      listing.set(key, [...(listing.get(key) ?? []), iter]);
    }
    if (listings.size >= MAX_LISTINGS) {
      listings.delete(listings.keys().next().value);
    }
    listings.set(folder, { changed, listing });
    return pick(listing.get(lower) ?? []);
  } catch {
    return undefined;
  }
}

/**
 * Find what an absolute path refers to the way Windows does: letter case and the kind of
 * separator don't matter. An exact match wins; parts that don't exist keep their spelling.
 */
export function resolveExistingPath(input: string): string {
  if (existsSync(input)) {
    return input;
  }
  const normalized = path.normalize(input.replace(/\\/g, "/"));
  const parent = path.dirname(normalized);
  if (parent === normalized) {
    return normalized;
  }
  const name = path.basename(normalized);
  const resolvedParent = resolveExistingPath(parent);
  return path.join(resolvedParent, findName(resolvedParent, name) ?? name);
}

/** functions whose second argument is a path too; anywhere else it may be file content */
const TWO_PATHS =
  /^(rename|copy|copyFile|cp|link|symlink|move|moveRename|(ensure|create)(Link|Symlink))(Sync|Async)?$/;
/** takes the start of a name to make up, not a path */
const NOT_A_PATH = /^mkdtemp/;

const isPath = (value: unknown): value is string =>
  typeof value === "string" && path.isAbsolute(value);

function resolveArguments(name: string, args: unknown[]): unknown[] {
  if (NOT_A_PATH.test(name)) {
    return args;
  }
  const result = [...args];
  // the target of a link may be relative to the link, which is for the system to resolve
  if (isPath(args[0])) {
    result[0] = resolveExistingPath(args[0]);
  }
  if (TWO_PATHS.test(name) && isPath(args[1])) {
    const target = resolveExistingPath(args[1]);
    // renaming a file to another spelling of its own name has to stay possible
    const source = isPath(result[0]) ? path.normalize(result[0]) : undefined;
    const wanted = path.normalize(args[1].replace(/\\/g, "/"));
    result[1] = target === source ? path.join(path.dirname(target), path.basename(wanted)) : target;
  }
  return result;
}

const wrapped = new WeakMap<object, object>();

/**
 * A file system module for game extensions, which are written for Windows and may spell a path
 * differently from what is on a case-sensitive disk. Returned untouched on Windows.
 */
export function caseTolerantFs<T extends object>(fs: T): T {
  if (process.platform === "win32") {
    return fs;
  }
  const known = wrapped.get(fs);
  if (known !== undefined) {
    return known as T;
  }
  const functions = new Map<PropertyKey, unknown>();
  const proxy = new Proxy(fs, {
    get: (target, key) => {
      const value: unknown = Reflect.get(target, key);
      if (key === "promises" || key === "default") {
        return typeof value === "object" && value !== null ? caseTolerantFs(value) : value;
      }
      // capitalized functions are classes
      if (typeof value !== "function" || typeof key !== "string" || /^[A-Z_]/.test(key)) {
        return value;
      }
      const cached = functions.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const result = new Proxy(value, {
        apply: (func, thisArg, args) =>
          Reflect.apply(
            func as (...params: unknown[]) => unknown,
            thisArg === proxy ? target : thisArg,
            resolveArguments(key, args),
          ),
      });
      functions.set(key, result);
      return result;
    },
  });
  wrapped.set(fs, proxy);
  return proxy;
}
