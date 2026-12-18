import * as path from "path";

import { selectors, types, util } from "@nexusmods/vortex-api";
import * as Redux from "redux";

interface IGameSupport {
  settingsPath?: (gameId: string) => string;
  appDataPath?: (gameId: string) => string;
}

const localAppData = (gameId: string): string =>
  process.env.LOCALAPPDATA || util.getGamePath(gameId, "localAppData");

const gameSupport = util.makeOverlayableDictionary<string, IGameSupport>(
  {
    fallout3: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "Fallout3"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "Fallout3"),
    },
    falloutnv: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "FalloutNV"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "FalloutNV"),
    },
    fallout4: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "Fallout4"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "Fallout4"),
    },
    fallout4vr: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "Fallout4VR"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "Fallout4VR"),
    },
    starfield: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "Starfield"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "Starfield"),
    },
    oblivion: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "Oblivion"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "Oblivion"),
    },
    skyrim: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "Skyrim"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "Skyrim"),
    },
    skyrimse: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "Skyrim Special Edition"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "Skyrim Special Edition"),
    },
    skyrimvr: {
      settingsPath: (gameId) =>
        path.join(util.getGamePath(gameId, "documents"), "My Games", "SkyrimVR"),
      appDataPath: (gameId) => path.join(localAppData(gameId), "SkyrimVR"),
    },
  },
  {
    xbox: {
      skyrimse: {
        settingsPath: (gameId) =>
          path.join(util.getGamePath(gameId, "documents"), "My Games", "Skyrim Special Edition MS"),
        appDataPath: (gameId) => path.join(localAppData(gameId), "Skyrim Special Edition MS"),
      },
      fallout4: {
        settingsPath: (gameId) =>
          path.join(util.getGamePath(gameId, "documents"), "My Games", "Fallout4 MS"),
        appDataPath: (gameId) => path.join(localAppData(gameId), "Fallout4 MS"),
      },
    },
    gog: {
      skyrimse: {
        settingsPath: (gameId) =>
          path.join(
            util.getGamePath(gameId, "documents"),
            "My Games",
            "Skyrim Special Edition GOG",
          ),
        appDataPath: (gameId) => path.join(localAppData(gameId), "Skyrim Special Edition GOG"),
      },
      enderalspecialedition: {
        settingsPath: (gameId) =>
          path.join(
            util.getGamePath(gameId, "documents"),
            "My Games",
            "Enderal Special Edition GOG",
          ),
        appDataPath: (gameId) => path.join(localAppData(gameId), "Enderal Special Edition GOG"),
      },
    },
    epic: {
      skyrimse: {
        settingsPath: (gameId) =>
          path.join(
            util.getGamePath(gameId, "documents"),
            "My Games",
            "Skyrim Special Edition EPIC",
          ),
        appDataPath: (gameId) => path.join(localAppData(gameId), "Skyrim Special Edition EPIC"),
      },
      fallout4: {
        settingsPath: (gameId) =>
          path.join(util.getGamePath(gameId, "documents"), "My Games", "Fallout4 EPIC"),
        appDataPath: (gameId) => path.join(localAppData(gameId), "Fallout4 EPIC"),
      },
    },
  },
  (gameId) => gameStoreForGame(gameId),
);

let gameStoreForGame: (gameId: string) => string = () => undefined;

export function initGameSupport(api: types.IExtensionApi) {
  gameStoreForGame = (gameId: string) =>
    selectors.discoveryByGame(api.store.getState(), gameId)?.store;
}

export function settingsPath(game: types.IGame): string {
  return gameSupport.get(game.id, "settingsPath")?.(game.id) ?? game.details?.settingsPath?.();
}

export function appDataPath(game: types.IGame): string {
  return gameSupport.get(game.id, "appDataPath")?.(game.id) ?? game.details?.appDataPath?.();
}
