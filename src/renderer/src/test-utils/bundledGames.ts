import * as nodeFs from "node:fs";
import Module, { createRequire } from "node:module";
import * as path from "node:path";

import { NexusGameDomain, NexusGameId, VortexGameId } from "@vortex/shared";
import * as exeVersion from "exe-version";

import type { IGame } from "../types/IGame";
import { caseTolerantFs } from "../util/caseTolerantFs";
import type { AppPath } from "../util/getVortexPath";
import { assignGameToExtension, getExtensionPath, getGamePath } from "../util/linux/gamePaths";
import { type IInstalledApp, withLinuxRegistry } from "../util/linux/registry";

export const gamesDir = path.resolve(__dirname, "../../../../extensions/games");
/** Every bundled game extension that has been built */
export const entryPoints = nodeFs
  .readdirSync(gamesDir)
  .map((name) =>
    ["index.cjs", "index.js"]
      .map((file) => path.join(gamesDir, name, "dist", file))
      .find((file) => nodeFs.existsSync(file)),
  )
  .filter((file) => file !== undefined);

const stub: any = new Proxy(function () {}, {
  get: (target, key) => {
    if (key === "then") return undefined;
    if (key === Symbol.toPrimitive) return () => "stub";
    if (key === Symbol.iterator) return () => [][Symbol.iterator]();
    if (key === "prototype") return target.prototype;
    return stub;
  },
  apply: () => stub,
  construct: () => stub,
  // bundlers copy modules onto an object with the same prototype
  getPrototypeOf: () => stub,
});

export interface IBundledGamesOptions {
  /** where the games are, as extensions find it in Vortex's state */
  discovered: () => Record<string, { path: string }>;
  storeHelper: object;
  /** Vortex's own file functions; those it adds to node's do nothing if left out */
  fs?: object;
  /** Vortex's own modules for extensions, stubbed if left out */
  modules?: { util: object; selectors: object; actions: object };
  /** what else is in Vortex's state */
  state?: () => { settings: object };
  /** what is in the Steam library, for games that look for it in the registry */
  steamApps?: () => IInstalledApp[];
}

/** Whatever an object doesn't have does nothing. */
const withStub = (real: object): any =>
  new Proxy(stub, { get: (_target, key) => Reflect.get(real, key) ?? stub[key] });

interface IDialogButton {
  label: string;
  action?: () => void;
}

/** A user who goes on with the setup and takes what is suggested */
function answerDialog(_type: string, _title: string, _content: object, buttons: IDialogButton[]) {
  const button =
    buttons.find(({ label }) => /^(continue|ignore|close|ok)$/i.test(label)) ??
    buttons.find(({ label }) => !/^cancel$/i.test(label)) ??
    buttons[0];
  button?.action?.();
  return Promise.resolve({ action: button?.label, input: {} });
}

/** Libraries the extensions share with Vortex, which are used for real. */
const libraries = new Map<string, unknown>(
  ["bluebird", "redux-act", "semver", "turbowalk", "vortex-parse-ini", "xml2js"].map((name) => [
    name,
    createRequire(__filename)(name) as unknown,
  ]),
);
libraries.set("exe-version", exeVersion);

/** Vortex hands every extension its own api, which knows the extension */
function makeApi(extensionPath: string, options: IBundledGamesOptions, apiFs: object): any {
  const util: Record<string, unknown> = {
    ...options.modules?.util,
    getVortexPath: (id: string) => getExtensionPath(extensionPath, id as AppPath),
    getGamePath,
    // never open a browser
    opn: () => Promise.resolve(),
    GameStoreHelper: options.storeHelper,
    getSafe: (state: unknown, keys: string[], fallback: unknown) =>
      keys.reduce<any>((value, key) => value?.[key], state) ?? fallback,
  };
  const actions = { ...options.modules?.actions, showDialog: answerDialog };
  const modules: Record<string, unknown> = {
    fs: apiFs,
    util: withStub(util),
    actions: withStub(actions),
    selectors: withStub(options.modules?.selectors ?? {}),
    NexusGameDomain,
    NexusGameId,
    VortexGameId,
  };
  const api: any = new Proxy(stub, {
    getPrototypeOf: () => api,
    get: (_target, key) => modules[String(key)] ?? stub[key],
  });
  return api;
}

type Loader = (request: string, ...args: unknown[]) => unknown;
const moduleApi = Module as unknown as { _load: Loader };

export interface ILoadedModType {
  id: string;
  isSupported: (gameId: string) => boolean;
  getPath: (game: IGame) => string;
}

export interface ILoadedGames {
  /** `file` is the extension's folder name; mod types are those the same extension registers */
  games: Array<{ file: string; game: IGame; modTypes: ILoadedModType[] }>;
  /** stand-ins for an extension Vortex downloads, which then registers like any other */
  placeholders: string[];
  failures: string[];
}

/** Loads the bundled game extensions as built. The api is a stub but for what finds files. */
export function loadBundledGames(options: IBundledGamesOptions): ILoadedGames {
  // as extensions get it: games choose their program by looking at what is installed
  const tolerantFs = caseTolerantFs(nodeFs);
  const vortexFs = options.fs ?? tolerantFs;
  const apiFs = withStub(vortexFs);
  const getState = () => ({
    ...options.state?.(),
    settings: {
      ...options.state?.().settings,
      ...settings,
      gameMode: { discovered: options.discovered() },
    },
  });
  // what extensions keep in the state themselves
  const reducers: Array<{ statePath: string[]; spec: any }> = [];
  let settings: Record<string, any> = {};
  const dispatch = (action: any) => {
    for (const { statePath, spec } of reducers) {
      const reduce = spec.reducers?.[action?.type];
      if (statePath[0] === "settings" && typeof reduce === "function") {
        const previous = settings[statePath[1]] ?? spec.defaults;
        settings = { ...settings, [statePath[1]]: reduce(previous, action.payload) };
      }
    }
    return action;
  };
  const extensionApi = withStub({
    getState,
    store: { getState, dispatch },
    showDialog: answerDialog,
    // whoever waits for an answer gets one
    events: { emit: (...args: unknown[]) => (args.at(-1) as any)?.call?.(undefined, null) },
    selectDir: ({ defaultPath }: { defaultPath: string }) => Promise.resolve(defaultPath),
  });
  let extensionPath = "";
  const load = moduleApi._load;
  moduleApi._load = function (this: unknown, request: string, ...args: unknown[]) {
    const external = !request.startsWith(".") && !path.isAbsolute(request);
    const builtin = Module.isBuiltin(request);
    if (request === "@nexusmods/vortex-api") {
      return makeApi(extensionPath, options, apiFs);
    }
    if (request === "winapi-bindings") {
      return withLinuxRegistry({}, options.steamApps ?? (() => []));
    }
    if (request === "fs" || request === "node:fs") {
      return tolerantFs;
    }
    if (libraries.has(request)) {
      return libraries.get(request);
    }
    return external && !builtin ? stub : load.call(this, request, ...args);
  };
  const games: ILoadedGames["games"] = [];
  const placeholders: string[] = [];
  const failures: string[] = [];
  try {
    for (const file of entryPoints) {
      const name = path.basename(path.dirname(path.dirname(file)));
      extensionPath = path.dirname(file);
      const modTypes: ILoadedModType[] = [];
      try {
        // a module loaded before would keep the api it got then
        const requireGame = createRequire(file);
        Object.keys(requireGame.cache)
          .filter((id) => id.startsWith(extensionPath))
          .forEach((id) => delete requireGame.cache[id]);
        const loaded = requireGame(file);
        const context = new Proxy(
          {},
          {
            get: (_target, key) =>
              key === "registerGame"
                ? (game: IGame) => {
                    assignGameToExtension(path.dirname(file), String(game.id));
                    games.push({ file: name, game, modTypes });
                  }
                : key === "registerReducer"
                  ? (statePath: string[], spec: object) => reducers.push({ statePath, spec })
                  : key === "registerModType"
                    ? (
                        id: string,
                        _priority: number,
                        isSupported: ILoadedModType["isSupported"],
                        getPath: ILoadedModType["getPath"],
                      ) => modTypes.push({ id, isSupported, getPath })
                    : key === "registerGameStub"
                      ? () => placeholders.push(name)
                      : key === "api"
                        ? extensionApi
                        : stub,
          },
        );
        (loaded.default ?? loaded)(context);
      } catch (err) {
        failures.push(`${name}: ${(err as Error).message}`);
      }
    }
  } finally {
    moduleApi._load = load;
  }
  return { games, placeholders, failures };
}
