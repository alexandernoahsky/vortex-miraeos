import { readFileSync, realpathSync, statSync } from "node:fs";
import * as path from "node:path";

import { resolveExistingPath } from "../caseTolerantFs";

type RegistryKeys = Map<string, Map<string, string>>;

/** The bulk of a prefix' registry, and nothing a game would be found through */
const SKIPPED_KEY =
  /^software\\(wow6432node\\)?(classes|microsoft\\windows( nt)?)\\(?!currentversion\\uninstall)/;

const cache = new Map<string, { modified: number; keys: RegistryKeys }>();

const unescape = (input: string) =>
  input.replace(/\\(?:x([0-9a-f]{1,4})|(.))/gi, (_match, code?: string, char?: string) =>
    code !== undefined ? String.fromCharCode(parseInt(code, 16)) : char,
  );

function parse(text: string): RegistryKeys {
  const result: RegistryKeys = new Map();
  let current: Map<string, string> | undefined;
  for (const line of text.split(/\r?\n/)) {
    const key = /^\[(.+)\]/.exec(line)?.[1];
    if (key !== undefined) {
      const name = unescape(key).toLowerCase();
      current = SKIPPED_KEY.test(name) ? undefined : new Map<string, string>();
      if (current !== undefined) {
        result.set(name, current);
      }
    } else if (current !== undefined) {
      const value = /^(?:@|"((?:[^"\\]|\\.)*)")=(?:str\(\d\):)?"((?:[^"\\]|\\.)*)"/.exec(line);
      if (value !== null) {
        // the default value has no name
        current.set(unescape(value[1] ?? "").toLowerCase(), unescape(value[2]));
      }
    }
  }
  return result;
}

function readKeys(filePath: string): RegistryKeys {
  try {
    const modified = statSync(filePath).mtimeMs;
    const cached = cache.get(filePath);
    if (cached?.modified === modified) {
      return cached.keys;
    }
    const keys = parse(readFileSync(filePath, "utf8"));
    cache.set(filePath, { modified, keys });
    return keys;
  } catch {
    // the prefix has yet to be set up
    return new Map();
  }
}

/** A 32-bit program's keys are kept under Wow6432Node, and extensions may ask for either. */
function keyVariants(key: string): string[] {
  const lower = key.toLowerCase().replace(/^\\|\\$/g, "");
  const plain = lower.replace(/^software\\wow6432node\\/, "software\\");
  return [...new Set([lower, plain, plain.replace(/^software\\/, "software\\wow6432node\\")])];
}

/** The Linux path of a Windows path in a prefix; undefined if there is nothing there. */
function toLinuxPath(prefixPath: string, input: string): string | undefined {
  const [, drive, rest] = /^([a-z]):[\\/]*(.*)$/i.exec(input);
  try {
    const root =
      drive.toLowerCase() === "c"
        ? path.join(prefixPath, "drive_c")
        : realpathSync(path.join(prefixPath, "dosdevices", `${drive.toLowerCase()}:`));
    const result = resolveExistingPath(path.join(root, rest.replace(/[\\/]+/g, "/")));
    statSync(result);
    return result.length > 1 ? result.replace(/\/$/, "") : result;
  } catch {
    return undefined;
  }
}

/** Read a text value from a Wine prefix' registry. Paths come back as Linux paths. */
export function readWineRegistry(
  prefixPath: string,
  hive: string,
  key: string,
  name: string,
): string | undefined {
  const fileName = { HKEY_LOCAL_MACHINE: "system.reg", HKEY_CURRENT_USER: "user.reg" }[hive];
  if (fileName === undefined) {
    return undefined;
  }
  const keys = readKeys(path.join(prefixPath, fileName));
  const value = keyVariants(key)
    .map((variant) => keys.get(variant)?.get(name.toLowerCase()))
    .find((candidate) => candidate !== undefined);
  return value !== undefined && /^[a-z]:[\\/]/i.test(value)
    ? toLinuxPath(prefixPath, value)
    : value;
}

/** Whether a game was registered in a prefix, though it is installed outside of it. */
export function isRegisteredInPrefix(prefixPath: string, gamePath: string): boolean {
  const keys = readKeys(path.join(prefixPath, "system.reg"));
  const name = path.basename(gamePath).toLowerCase();
  for (const values of keys.values()) {
    for (const value of values.values()) {
      if (
        /^[abd-z]:[\\/]/i.test(value) &&
        value.toLowerCase().includes(name) &&
        toLinuxPath(prefixPath, value) === gamePath
      ) {
        return true;
      }
    }
  }
  return false;
}
