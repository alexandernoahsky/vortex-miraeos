const Promise = require("bluebird");
const { existsSync } = require("fs");
const path = require("path");
const winapi = require("winapi-bindings");
const { fs, util } = require("@nexusmods/vortex-api");

const LINUX_EXECUTABLE = "PrisonArchitect";
const executable = process.platform === "linux" ? LINUX_EXECUTABLE : "Prison Architect64.exe";

// on Linux, Steam installs either edition; the Windows one runs through Proton
const isLinuxEdition = (gamePath) =>
  process.platform === "linux" && existsSync(path.join(gamePath, LINUX_EXECUTABLE));

// looked up on use, because the folder depends on where the game was found
const modsPath = (gamePath) =>
  isLinuxEdition(gamePath)
    ? path.join(util.getVortexPath("home"), ".Prison Architect", "mods")
    : path.resolve(
        util.getVortexPath("appData"),
        "..",
        "Local",
        "Introversion",
        "Prison Architect",
        "mods",
      );

const GAME_ID = "prisonarchitect";
const STEAM_ID = 233450;
const STEAM_DLL = "steam_api64.dll";

function requiresLauncher(gamePath) {
  return fs
    .readdirAsync(gamePath)
    .then((files) =>
      files.find((file) => file.endsWith(STEAM_DLL)) !== undefined
        ? Promise.resolve({ launcher: "steam" })
        : Promise.resolve(undefined),
    )
    .catch((err) => Promise.reject(err));
}

function findGame() {
  try {
    const instPath = winapi.RegGetValue(
      "HKEY_LOCAL_MACHINE",
      "SOFTWARE\\Introversion Software\\Prison Architect",
      "Install Dir",
    );
    if (!instPath) {
      throw new Error("empty registry key");
    }
    return Promise.resolve(instPath.value);
  } catch (err) {
    return util.GameStoreHelper.findByAppId(STEAM_ID.toString(), "steam").then(
      (game) => game.gamePath,
    );
  }
}

async function getGameVersion(discoveryPath) {
  try {
    const fileData = await fs.readFileAsync(
      path.join(discoveryPath, "Launcher", "launcher-settings.json"),
      { encoding: "utf8" },
    );
    const data = JSON.parse(fileData);
    return Promise.resolve(data.version);
  } catch (err) {
    return Promise.reject(new util.DataInvalid("Failed to parse game version"));
  }
}

function setup(discovery) {
  return fs.ensureDirWritableAsync(modsPath(discovery.path), () => Promise.resolve());
}

function main(context) {
  context.registerGame({
    id: GAME_ID,
    name: "Prison Architect",
    logo: "gameart.jpg",
    mergeMods: true,
    queryPath: findGame,
    queryModPath: modsPath,
    //requiresLauncher,
    executable: () => executable,
    getGameVersion,
    requiredFiles: [executable],
    environment: {
      SteamAPPId: STEAM_ID.toString(),
    },
    details: {
      steamAppId: STEAM_ID,
    },
    setup,
  });

  return true;
}

module.exports = {
  default: main,
};
