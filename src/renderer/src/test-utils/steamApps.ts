export interface ISteamApp {
  appId: string;
  /** the title in Steam's library, which some extensions search for */
  name: string;
  /** its folder below steamapps/common */
  folder: string;
  /** what Steam starts in the Linux edition, if there is one */
  linuxProgram?: string;
  /** what it starts in the Windows edition, where the extension names the Linux one */
  windowsProgram?: string;
}

/** The bundled games as Steam installs them, by Vortex' id. From Steam's public app data. */
export const STEAM_APPS: Record<string, ISteamApp> = {
  "7daystodie": {
    appId: "251570",
    name: "7 Days to Die",
    folder: "7 Days To Die",
    linuxProgram: "7DaysToDie.sh",
  },
  ahatintime: {
    appId: "253230",
    name: "A Hat in Time",
    folder: "HatinTime",
  },
  baldursgate3: {
    appId: "1086940",
    name: "Baldur's Gate 3",
    folder: "Baldurs Gate 3",
  },
  battletech: {
    appId: "637090",
    name: "BATTLETECH",
    folder: "BATTLETECH",
    linuxProgram: "BattleTech",
  },
  bladeandsorcery: {
    appId: "629730",
    name: "Blade & Sorcery",
    folder: "Blade & Sorcery",
  },
  bloodstainedritualofthenight: {
    appId: "692850",
    name: "Bloodstained: Ritual of the Night",
    folder: "Bloodstained Ritual of the Night",
  },
  breakingwheel: {
    appId: "545890",
    name: "Breaking Wheel",
    folder: "Breaking Wheel",
  },
  codevein: {
    appId: "678960",
    name: "CODE VEIN",
    folder: "CODE VEIN",
  },
  conanexiles: {
    appId: "440900",
    name: "Conan Exiles Enhanced",
    folder: "Conan Exiles",
  },
  darkestdungeon: {
    appId: "262060",
    name: "Darkest Dungeon®",
    folder: "DarkestDungeon",
    linuxProgram: "_linux/darkest.bin.x86_64",
  },
  darksouls: {
    appId: "211420",
    name: "DARK SOULS™: Prepare To Die Edition",
    folder: "Dark Souls Prepare to Die Edition",
  },
  darksouls2: {
    appId: "236430",
    name: "DARK SOULS™ II",
    folder: "Dark Souls II",
  },
  dawnofman: {
    appId: "858810",
    name: "Dawn of Man",
    folder: "DawnOfMan",
  },
  divinityoriginalsin2: {
    appId: "435150",
    name: "Divinity: Original Sin 2",
    folder: "Divinity Original Sin 2",
  },
  divinityoriginalsin2definitiveedition: {
    appId: "435150",
    name: "Divinity: Original Sin 2",
    folder: "Divinity Original Sin 2",
  },
  dragonage: {
    appId: "17450",
    name: "Dragon Age: Origins",
    folder: "Dragon Age Origins",
  },
  dragonage2: {
    appId: "1238040",
    name: "Dragon Age II: Ultimate Edition",
    folder: "Dragon Age II",
  },
  dragonsdogma: {
    appId: "367500",
    name: "Dragon's Dogma: Dark Arisen",
    folder: "DDDA",
  },
  elex: {
    appId: "411300",
    name: "ELEX",
    folder: "ELEX",
  },
  enderal: {
    appId: "933480",
    name: "Enderal: Forgotten Stories",
    folder: "Enderal",
  },
  factorio: {
    appId: "427520",
    name: "Factorio",
    folder: "Factorio",
    linuxProgram: "bin/x64/factorio",
  },
  fallout3: {
    appId: "22300",
    name: "Fallout 3",
    folder: "Fallout 3",
  },
  fallout4: {
    appId: "377160",
    name: "Fallout 4",
    folder: "Fallout 4",
  },
  fallout4vr: {
    appId: "611660",
    name: "Fallout 4 VR",
    folder: "Fallout 4 VR",
  },
  falloutnv: {
    appId: "22380",
    name: "Fallout: New Vegas",
    folder: "Fallout New Vegas",
  },
  galacticcivilizations3: {
    appId: "976210",
    name: "Galactic Civilizations III",
    folder: "Galactic Civilizations III",
  },
  gardenpaws: {
    appId: "840010",
    name: "Garden Paws",
    folder: "Garden Paws",
  },
  greedfall: {
    appId: "606880",
    name: "GreedFall",
    folder: "GreedFall",
  },
  grimdawn: {
    appId: "219990",
    name: "Grim Dawn",
    folder: "Grim Dawn",
  },
  grimrock: {
    appId: "207170",
    name: "Legend of Grimrock",
    folder: "Legend of Grimrock",
    linuxProgram: "Grimrock.bin.x86",
    windowsProgram: "grimrock.exe",
  },
  kenshi: {
    appId: "233860",
    name: "Kenshi",
    folder: "Kenshi",
  },
  kerbalspaceprogram: {
    appId: "220200",
    name: "Kerbal Space Program",
    folder: "Kerbal Space Program",
    linuxProgram: "KSP.x86_64",
    windowsProgram: "KSP_x64.exe",
  },
  kingdomcomedeliverance: {
    appId: "379430",
    name: "Kingdom Come: Deliverance",
    folder: "KingdomComeDeliverance",
  },
  halothemasterchiefcollection: {
    appId: "976730",
    name: "Halo: The Master Chief Collection",
    folder: "Halo The Master Chief Collection",
  },
  monsterhunterworld: {
    appId: "582010",
    name: "Monster Hunter: World",
    folder: "Monster Hunter World",
  },
  morrowind: {
    appId: "22320",
    name: "The Elder Scrolls III: Morrowind",
    folder: "Morrowind",
  },
  mountandblade: {
    appId: "22100",
    name: "Mount & Blade",
    folder: "Mount and Blade",
  },
  mbwarband: {
    appId: "48700",
    name: "Mount & Blade: Warband",
    folder: "MountBlade Warband",
    linuxProgram: "mb_warband_linux",
  },
  mbwithfireandsword: {
    appId: "48720",
    name: "Mount & Blade: With Fire and Sword",
    folder: "Mount & Blade With Fire and Sword",
  },
  nehrim: {
    appId: "1014940",
    name: "Nehrim: At Fate's Edge",
    folder: "Nehrim",
  },
  nwnee: {
    appId: "704450",
    name: "Neverwinter Nights: Enhanced Edition",
    folder: "Neverwinter Nights",
    linuxProgram: "bin/linux-x86/nwmain-linux",
  },
  nomanssky: {
    appId: "275850",
    name: "No Man's Sky",
    folder: "No Man's Sky",
  },
  oblivion: {
    appId: "22330",
    name: "The Elder Scrolls IV: Oblivion Game of the Year Edition (2009)",
    folder: "Oblivion",
  },
  oxygennotincluded: {
    appId: "457140",
    name: "Oxygen Not Included",
    folder: "OxygenNotIncluded",
    linuxProgram: "OxygenNotIncluded",
    windowsProgram: "OxygenNotIncluded.exe",
  },
  pathfinderkingmaker: {
    appId: "640820",
    name: "Pathfinder: Kingmaker",
    folder: "Pathfinder Kingmaker",
  },
  pathfinderwrathoftherighteous: {
    appId: "1184370",
    name: "Pathfinder: Wrath of the Righteous - Enhanced Edition",
    folder: "Pathfinder Second Adventure",
  },
  pillarsofeternity2: {
    appId: "560130",
    name: "Pillars of Eternity II: Deadfire",
    folder: "Pillars of Eternity II",
    linuxProgram: "PillarsOfEternityII",
  },
  prisonarchitect: {
    appId: "233450",
    name: "Prison Architect",
    folder: "Prison Architect",
    linuxProgram: "PrisonArchitect",
    windowsProgram: "Prison Architect64.exe",
  },
  rimworld: {
    appId: "294100",
    name: "RimWorld",
    folder: "RimWorld",
    linuxProgram: "RimWorldLinux",
  },
  sekiro: {
    appId: "814380",
    name: "Sekiro™: Shadows Die Twice",
    folder: "Sekiro",
  },
  shadowrunreturns: {
    appId: "234650",
    name: "Shadowrun Returns",
    folder: "Shadowrun Returns",
    linuxProgram: "Shadowrun",
  },
  thesims3: {
    appId: "47890",
    name: "The Sims™ 3",
    folder: "The Sims 3",
  },
  thesims4: {
    appId: "1222670",
    name: "The Sims™ 4",
    folder: "The Sims 4",
  },
  skyrim: {
    appId: "72850",
    name: "The Elder Scrolls V: Skyrim",
    folder: "Skyrim",
  },
  skyrimse: {
    appId: "489830",
    name: "The Elder Scrolls V: Skyrim Special Edition",
    folder: "Skyrim Special Edition",
  },
  skyrimvr: {
    appId: "611670",
    name: "The Elder Scrolls V: Skyrim VR",
    folder: "SkyrimVR",
  },
  spyroreignitedtrilogy: {
    appId: "996580",
    name: "Spyro™ Reignited Trilogy",
    folder: "Spyro Reignited Trilogy",
  },
  starbound: {
    appId: "211820",
    name: "Starbound",
    folder: "Starbound",
    linuxProgram: "linux/run-client.sh",
    windowsProgram: "win64/starbound.exe",
  },
  stardewvalley: {
    appId: "413150",
    name: "Stardew Valley",
    folder: "Stardew Valley",
    linuxProgram: "StardewValley",
    windowsProgram: "Stardew Valley.exe",
  },
  stateofdecay: {
    appId: "241540",
    name: "State of Decay",
    folder: "State of Decay",
  },
  survivingmars: {
    appId: "464920",
    name: "Surviving Mars",
    folder: "Surviving Mars",
    linuxProgram: "MarsSteam",
  },
  kotor: {
    appId: "32370",
    name: "STAR WARS™ Knights of the Old Republic™",
    folder: "swkotor",
  },
  kotor2: {
    appId: "208580",
    name: "STAR WARS™ Knights of the Old Republic™ II: The Sith Lords™",
    folder: "Knights of the Old Republic II",
    linuxProgram: "KOTOR2",
  },
  teamfortress2: {
    appId: "440",
    name: "Team Fortress 2",
    folder: "Team Fortress 2",
    linuxProgram: "tf.sh",
    windowsProgram: "tf_win64.exe",
  },
  teso: {
    appId: "306130",
    name: "The Elder Scrolls Online",
    folder: "Zenimax Online",
  },
  torchlight2: {
    appId: "200710",
    name: "Torchlight II",
    folder: "Torchlight II",
    linuxProgram: "ModLauncher.bin.x86_64",
    windowsProgram: "ModLauncher.exe",
  },
  totalwarthreekingdoms: {
    appId: "779340",
    name: "Total War: THREE KINGDOMS",
    folder: "Total War THREE KINGDOMS",
    linuxProgram: "ThreeKingdoms.sh",
  },
  vampirebloodlines: {
    appId: "2600",
    name: "Vampire: The Masquerade - Bloodlines",
    folder: "Vampire The Masquerade - Bloodlines",
  },
  warthunder: {
    appId: "236390",
    name: "War Thunder",
    folder: "War Thunder",
    linuxProgram: "linux64/aces",
    windowsProgram: "win64/aces.exe",
  },
  witcher: {
    appId: "20900",
    name: "The Witcher: Enhanced Edition",
    folder: "The Witcher Enhanced Edition",
  },
  witcher2: {
    appId: "20920",
    name: "The Witcher 2: Assassins of Kings Enhanced Edition",
    folder: "the witcher 2",
    linuxProgram: "launcher",
    windowsProgram: "bin/witcher2.exe",
  },
  witcher3: {
    appId: "292030",
    name: "The Witcher 3: Wild Hunt — Remastered",
    folder: "The Witcher 3",
  },
  wolcenlordsofmayhem: {
    appId: "424370",
    name: "Wolcen: Lords of Mayhem",
    folder: "Wolcen",
  },
  worldoftanks: {
    appId: "1407200",
    name: "World of Tanks",
    folder: "World of Tanks",
  },
  x4foundations: {
    appId: "392160",
    name: "X4: Foundations",
    folder: "X4 Foundations",
    linuxProgram: "testandlaunch",
  },
  xcom2: {
    appId: "268500",
    name: "XCOM 2",
    folder: "XCOM 2",
  },
  "xcom2-wotc": {
    appId: "268500",
    name: "XCOM 2",
    folder: "XCOM 2",
  },
  xrebirth: {
    appId: "2870",
    name: "X Rebirth",
    folder: "X Rebirth",
    linuxProgram: "testandlaunch",
  },
};
