import path from "path";

import { selectors, types, util } from "@nexusmods/vortex-api";

interface IDAGame {
  id: string;
  readonly modPath: string;
  getAddinsFolder?: (api: types.IExtensionApi) => string;
}

// Dragon age game information.
export const DA_GAMES: { [gameName: string]: IDAGame } = {
  DragonAge1: {
    id: "dragonage",
    get modPath() {
      return path.join(util.getGamePath("dragonage", "documents"), "BioWare", "Dragon Age");
    },
  },
  DragonAge2: {
    id: "dragonage2",
    get modPath() {
      return path.join(
        util.getGamePath("dragonage2", "documents"),
        "BioWare",
        "Dragon Age 2" /*, 'packages', 'core', 'override'*/,
      );
    },
    getAddinsFolder: (api: types.IExtensionApi) => {
      const state = api.getState();
      const discovery = selectors.discoveryByGame(state, "dragonage2");
      return discovery?.path
        ? path.join(discovery.path, "addins")
        : path.join(
            util.getGamePath("dragonage2", "documents"),
            "BioWare",
            "Dragon Age 2" /*, 'packages', 'core', 'override'*/,
          );
    },
  },
};
