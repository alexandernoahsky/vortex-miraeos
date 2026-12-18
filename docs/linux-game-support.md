# Game support on Linux

This table is written by `bundledGamesParity.linux.test.ts`. Change the test, not this file, and
update it with `pnpm exec vitest run -u bundledGamesParity` from `src/renderer`.

For every game extension that comes with Vortex, the test installs the game in a made-up Steam or
Heroic library, lets Vortex find it and set it up, deploys two mods to each of its mod folders,
removes them, and compares every file with how it was before. The game files are stand-ins, so
**the test doesn't show that a game runs or loads its mods**.

- `<game>` is the folder the game is installed in, `<prefix>` the user's folder in its Proton or
  Wine prefix, `~` the home folder.
- "Tested with" is where the test installed the game. Other stores may work too.
- "Unconfirmed" means we found no source for where that Linux edition looks for mods.
  For X4: Foundations that goes for the mods it keeps in its documents folder.
- 7 Days to Die asks for its mod folder; the table shows the one it suggests.
- Games that Proton or their anti-cheat don't run on Linux are not marked.

| Game | Tested with | Mods, Windows edition | Find, deploy, remove | Mods, Linux edition |
| --- | --- | --- | --- | --- |
| 7 Days to Die | Steam | `<prefix>/AppData/Roaming/7DaysToDie/Mods` | passed | `~/.config/7DaysToDie/Mods` (unconfirmed) |
| A Hat in Time | Steam | `<game>/HatInTimeGame/Mods` | passed | none |
| Baldur's Gate 3 | Steam | `<prefix>/AppData/Local/Larian Studios/Baldur's Gate 3/Mods` | passed | none |
| BattleTech | Steam | `<prefix>/Documents/My Games/BattleTech/mods` | passed | `~/Documents/My Games/BattleTech/mods` (unconfirmed) |
| Blade & Sorcery | Steam | `<game>/BladeAndSorcery_Data/StreamingAssets/Mods` | passed | none |
| Bloodstained: Ritual of the Night | Steam | `<game>/BloodstainedROTN/Content/Paks/~mods` | passed | none |
| Breaking Wheel | Steam | `<game>/ModdingTools` | passed | none |
| Code Vein | Steam | `<game>/CodeVein/content/paks/~mods` | passed | none |
| Conan Exiles | Steam | `<game>/ConanSandbox/Mods` | passed | none |
| Daggerfall Unity | chosen by hand | `<game>/DaggerfallUnity_Data/StreamingAssets` | passed | none |
| Dark Souls | Steam | `<game>/DATA/dsfix/tex_override` | passed | none |
| Dark Souls II | Steam | `<game>` | passed | none |
| Darkest Dungeon | Steam | `<game>/mods` | passed | `<game>/mods` |
| Dawn of Man | Steam | `<game>/Mods` | passed | none |
| Divinity: Original Sin 2 Definitive Edition | Steam | `<prefix>/Documents/Larian Studios/Divinity Original Sin 2 Definitive Edition/Mods` | passed | none |
| Divinity: Original Sin 2 Original Edition | Steam | `<prefix>/Documents/Larian Studios/Divinity Original Sin 2/Mods` | passed | none |
| Dragon Age 2 | Steam | `<prefix>/Documents/BioWare/Dragon Age 2/packages/core/override` | passed | none |
| Dragon Age: Origins | Steam | `<prefix>/Documents/BioWare/Dragon Age/packages/core/override` | passed | none |
| Dragon's Dogma | Steam | `<game>/nativePC` | passed | none |
| Elex | Steam | `<game>/data/packed` | passed | none |
| Enderal | Steam | `<game>/Data` | passed | none |
| Factorio | Steam | `<prefix>/AppData/Roaming/Factorio/mods` | passed | `~/.factorio/mods` |
| Fallout 3 | Steam | `<game>/Data` | passed | none |
| Fallout 4 | Steam | `<game>/Data` | passed | none |
| Fallout 4 VR | Steam | `<game>/Data` | passed | none |
| Fallout: New Vegas | Steam | `<game>/Data` | passed | none |
| Galactic Civilizations III | Steam | `<prefix>/Documents/My Games/GalCiv3` | passed | none |
| Garden Paws | Steam | `<game>/Mods` | passed | none |
| GreedFall | Steam | `<game>/datalocal` | passed | none |
| Grim Dawn | Steam | `<game>/mods` | passed | none |
| Halo: The Master Chief Collection | Steam | `<game>` | passed | none |
| Kenshi | Steam | `<game>/mods` | passed | none |
| Kerbal Space Program | Steam | `<game>/GameData` | passed | `<game>/GameData` |
| Kingdom Come: Deliverance | Steam | `<game>/Mods` | passed | none |
| Legend of Grimrock | Steam | `<prefix>/Documents/Almost Human/Legend of Grimrock/Dungeons` | passed | `~/Documents/Almost Human/Legend of Grimrock/Dungeons` (unconfirmed) |
| Monster Hunter: World | Steam | `<game>/nativePC` | passed | none |
| Morrowind | Steam | `<game>/Data Files` | passed | none |
| Mount & Blade | Steam | `<game>/modules` | passed | none |
| Mount & Blade: Warband | Steam | `<game>/modules` | passed | `<game>/modules` |
| Mount & Blade: With Fire and Sword | Steam | `<game>/modules` | passed | none |
| Nehrim: At Fate's Edge | Steam | `<game>/data` | passed | none |
| Neverwinter Nights | GOG, with Heroic | `<game>` | passed | none |
| Neverwinter Nights 2 | GOG, with Heroic | `<prefix>/Documents/Neverwinter Nights 2` | passed | none |
| Neverwinter Nights: Enhanced Edition | Steam | `<prefix>/Documents/Neverwinter Nights` | passed | `~/.local/share/Neverwinter Nights` |
| No Man's Sky | Steam | `<game>/GAMEDATA/MODS` | passed | none |
| Oblivion | Steam | `<game>/data` | passed | none |
| Oxygen Not Included | Steam | `<game>/Mods` | passed | `<game>/Mods` |
| Pathfinder: Kingmaker | Steam | `<game>/Mods` | passed | none |
| Pathfinder: Wrath of the Righteous | Steam | `<game>/Mods` | passed | none |
| Pillars of Eternity II: Deadfire | Steam | `<game>/PillarsOfEternityII_Data/override` | passed | `<game>/PillarsOfEternityII_Data/override` |
| Prison Architect | Steam | `<prefix>/AppData/Local/Introversion/Prison Architect/mods` | passed | `~/.Prison Architect/mods` |
| RimWorld | Steam | `<game>/Mods` | passed | `<game>/Mods` |
| Sekiro | Steam | `<game>/mods` | passed | none |
| Shadowrun Returns | Steam | `<game>/Shadowrun_Data/StreamingAssets/ContentPacks` | passed | `<game>/Shadowrun_Data/StreamingAssets/ContentPacks` |
| Skyrim | Steam | `<game>/Data` | passed | none |
| Skyrim Special Edition | Steam | `<game>/Data` | passed | none |
| Skyrim VR | Steam | `<game>/Data` | passed | none |
| Spyro Reignited Trilogy | Steam | `<game>/falcon/content/paks/~mods` | passed | none |
| Star Wars: KOTOR | Steam | `<game>/override` | passed | none |
| Star Wars: KOTOR II | Steam | `<game>/override` | passed | `<game>/steamassets/Override` |
| Starbound | Steam | `<game>/mods` | passed | `<game>/mods` |
| Stardew Valley | Steam | `<game>/Mods` | passed | `<game>/Mods` |
| State of Decay | Steam | `<game>/game` | passed | none |
| Surviving Mars | Steam | `<prefix>/AppData/Roaming/Surviving Mars/mods` | passed | not supported, use the Windows edition |
| Team Fortress 2 | Steam | `<game>/tf/custom` | passed | `<game>/tf/custom` |
| The Elder Scrolls Online | Steam | `<prefix>/Documents/Elder Scrolls Online/live/Addons` | passed | none |
| The Sims 3 | Steam | `<prefix>/Documents/Electronic Arts/The Sims 3/Mods/Packages` | passed | none |
| The Sims 4 | Steam | `<prefix>/Documents/Electronic Arts/The Sims 4/Mods/Vortex Mods` | passed | none |
| The Witcher | Steam | `<game>/Data/Override` | passed | none |
| The Witcher 2 | Steam | `<game>/CookedPC` | passed | `<game>/CookedPC` |
| The Witcher 3 | Steam | `<game>/Mods` | passed | none |
| Torchlight II | Steam | `<prefix>/Documents/My Games/runic games/torchlight 2/mods` | passed | `~/Documents/My Games/runic games/torchlight 2/mods` (unconfirmed) |
| Total War: Three Kingdoms | Steam | `<game>/data` | passed | not supported, use the Windows edition |
| Untitled Goose Game | Epic, with Heroic | `<game>/BepInEx/plugins` | passed | none |
| Vampire: The Masquerade Bloodlines | Steam | `<game>/Vampire` | passed | none |
| War Thunder | Steam | `<game>/UserSkins` | passed | `<game>/UserSkins` |
| Wolcen: Lords Of Mayhem | Steam | `<game>/Game` | passed | none |
| World Of Tanks | Steam | `<game>/res_mods/1.30.0.0` | passed | none |
| X Rebirth | Steam | `<game>/extensions` | passed | `<game>/extensions` |
| X4: Foundations | Steam | `<game>/extensions` | passed | `<game>/extensions` |
| XCOM 2 | Steam | `<game>/XComGame/Mods` | passed | none |
| XCOM 2: War of the Chosen | Steam | `<game>/XCom2-WarOfTheChosen/XComGame/Mods` | passed | none |

## Not in the table

- Microsoft Flight Simulator: its extension only supports Windows.
- Games from the Xbox app: there is no such app on Linux.
- Games whose extension Vortex downloads when you first manage them: `cyberpunk2077`, `dmc5`, `mount-and-blade2`, `palworld`, `re2remake`, `re3remake`, `starfield`, `subnautica`, `subnauticabelowzero`. They use the same game support, but weren't tested.
