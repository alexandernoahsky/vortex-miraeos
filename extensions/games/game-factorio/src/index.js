const Promise = require("bluebird");
const { existsSync } = require("fs");
const path = require("path");
const { fs, log, util } = require("@nexusmods/vortex-api");

function findGame() {
  return util.GameStoreHelper.findByName("Factorio", "steam").then((game) => game.gamePath);
}

const LINUX_EXECUTABLE = "bin/x64/factorio";

// on Linux, Steam installs either edition; the Windows one runs through Proton
function isLinuxEdition(gamePath) {
  if (process.platform === "win32") {
    return false;
  }
  return gamePath === undefined || existsSync(path.join(gamePath, LINUX_EXECUTABLE));
}

function modPath(gamePath) {
  return isLinuxEdition(gamePath)
    ? path.join(util.getVortexPath("home"), ".factorio", "mods")
    : path.join(util.getVortexPath("appData"), "Factorio", "mods");
}

function gameExecutable(gamePath) {
  return isLinuxEdition(gamePath) ? LINUX_EXECUTABLE : "bin/x64/Factorio.exe";
}

function prepareForModding(discovery) {
  return fs.ensureDirAsync(modPath(discovery.path));
}

function main(context) {
  context.registerGame({
    id: "factorio",
    name: "Factorio",
    mergeMods: true,
    queryPath: findGame,
    queryModPath: modPath,
    logo: "gameart.jpg",
    executable: gameExecutable,
    requiredFiles: ["data/core/graphics/factorio.ico"],
    setup: prepareForModding,
    environment: {
      SteamAPPId: "427520",
    },
    details: {
      steamAppId: 427520,
    },
  });

  return true;
}

module.exports = {
  default: main,
};
