import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import getVortexPath from "../getVortexPath";
import { readLutrisLibrary } from "./lutris";

describe("readLutrisLibrary", () => {
  let root: string;
  let db: DatabaseSync;

  const add = async (id: number, row: Record<string, string | number>, yaml?: string) => {
    const values = { name: `Game ${id}`, slug: `game-${id}`, runner: "wine", installed: 1, ...row };
    const keys = Object.keys(values);
    db.prepare(
      `INSERT INTO games (id, ${keys.join(", ")}) VALUES (?, ${keys.map(() => "?").join(", ")})`,
    ).run(id, ...Object.values(values));
    if (yaml !== undefined) {
      await writeFile(path.join(root, "games", `${row.configpath}.yml`), yaml);
    }
  };
  const folder = async (...parts: string[]) => {
    const result = path.join(root, ...parts);
    await mkdir(result, { recursive: true });
    return result;
  };

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "vortex-lutris-"));
    await folder("games");
    db = new DatabaseSync(path.join(root, "pga.db"));
    db.exec(
      "CREATE TABLE games (id INTEGER PRIMARY KEY, name TEXT, slug TEXT, runner TEXT, " +
        "directory TEXT, installed INTEGER, configpath TEXT, service TEXT, service_id TEXT)",
    );
  });
  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  it("reads a GOG game, even while Lutris has the database open", async () => {
    const prefix = await folder("witcher");
    const gamePath = await folder("witcher", "drive_c", "GOG Games", "The Witcher 2");
    await add(
      7,
      { service: "gog", service_id: "1207658930", directory: prefix, configpath: "witcher-1" },
      `game:\n  exe: drive_c/GOG Games/The Witcher 2/Launcher.exe\n  prefix: ${prefix}\n`,
    );

    expect(readLutrisLibrary([{ data: root, config: root }])).toEqual([
      expect.objectContaining({
        launcher: "lutris",
        store: "gog",
        appid: "1207658930",
        name: "Game 7",
        gamePath,
        windows: true,
        prefixPath: prefix,
        launchUrl: "lutris:rungameid/7",
      }),
    ]);
  });

  it.each([
    ["egs", ".egstore", "epic", "x"],
    ["gog", "goggame-12.info", "gog", "x"],
    ["ea_app", "__Installer", "lutris", "game-1"],
  ])("finds the top folder of a %s game by its %s", async (service, marker, store, appid) => {
    const prefix = await folder("prefix");
    const gamePath = await folder("prefix", "drive_c", "Games", "Deep");
    await folder("prefix", "drive_c", "Games", "Deep", "bin", "x64");
    await folder("prefix", "drive_c", "Games", "Deep", marker);
    await add(
      1,
      { service, service_id: "x", directory: prefix, configpath: "a" },
      `game:\n  exe: ${gamePath}/bin/x64/game.exe\n  prefix: ${prefix}\n`,
    );

    expect(readLutrisLibrary([{ data: root, config: root }])).toEqual([
      expect.objectContaining({
        store,
        appid,
        gamePath,
        executable: path.join("bin", "x64", "game.exe"),
      }),
    ]);
  });

  it("uses the Wine version picked in Lutris", async () => {
    const directory = await folder("game");
    const bin = path.join(await folder("runners", "wine", "wine-ge-8", "bin"), "wine");
    await writeFile(bin, "");
    await add(1, { directory, configpath: "a" }, "game: {}\nwine:\n  version: wine-ge-8\n");
    await add(2, { directory, configpath: "b" }, "game: {}\n");

    const games = readLutrisLibrary([{ data: root, config: root }]);
    expect(games[0].runner).toEqual({ type: "wine", bin });
    expect(games[1].runner).toEqual({ type: "wine", bin: "umu-run" });
  });

  it("reads a Linux game and one added by hand", async () => {
    const directory = await folder("native");
    await add(
      3,
      { runner: "linux", directory, configpath: "n" },
      `game:\n  exe: ${directory}/start.sh\n`,
    );

    const [game] = readLutrisLibrary([{ data: root, config: root }]);
    expect(game).toMatchObject({
      store: "lutris",
      appid: "game-3",
      windows: false,
      gamePath: directory,
    });
    expect(game.prefixPath).toBeUndefined();
  });

  it("skips games that are gone, not installed or use another runner", async () => {
    const directory = await folder("game");
    await add(1, { directory: path.join(root, "gone"), configpath: "a" });
    await add(2, { directory, installed: 0, configpath: "b" });
    await add(3, { directory, runner: "dosbox", configpath: "c" });
    await add(4, { directory, configpath: "no-such-file" });

    expect(readLutrisLibrary([{ data: root, config: root }]).map((game) => game.appid)).toEqual([
      "game-4",
    ]);
  });

  it("is empty without Lutris or with a damaged database", async () => {
    const other = await folder("other");
    expect(readLutrisLibrary([{ data: other, config: other }])).toEqual([]);
    await writeFile(path.join(other, "pga.db"), "not a database");
    expect(readLutrisLibrary([{ data: other, config: other }])).toEqual([]);
  });

  const read = () => readLutrisLibrary([{ data: root, config: root }]);

  it("finds the prefix from the program when none is set, like Lutris", async () => {
    const prefix = await folder("found", "pfx");
    await folder("found", "pfx", "drive_c", "Game");
    await writeFile(path.join(prefix, "user.reg"), "");
    await add(1, { configpath: "a" }, `game:\n  exe: ${prefix}/drive_c/Game/g.exe\n`);
    const loose = await folder("loose");
    await add(2, { configpath: "b" }, `game:\n  exe: ${loose}/g.exe\n`);

    const [inPrefix, outside] = read();
    expect(inPrefix.prefixPath).toBe(prefix);
    expect(outside.prefixPath).toBe(path.join(getVortexPath("home"), ".wine"));
  });

  it("expands the home folder and ignores the case of the program's path", async () => {
    const prefix = await folder("prefix");
    const gamePath = await folder("prefix", "drive_c", "Games", "Mine");
    await add(
      1,
      { directory: prefix, configpath: "a" },
      "game:\n  exe: drive_c/games/MINE/g.exe\n  prefix: ~/p\n",
    );

    expect(read()).toEqual([
      expect.objectContaining({ gamePath, prefixPath: path.join(getVortexPath("home"), "p") }),
    ]);
  });

  it("doesn't take the prefix for a game that was moved away", async () => {
    const prefix = await folder("prefix");
    await folder("prefix", "drive_c");
    await add(
      1,
      { directory: prefix, configpath: "a" },
      `game:\n  exe: drive_c/Gone/g.exe\n  prefix: ${prefix}\n`,
    );

    expect(read()).toEqual([]);
  });

  it.skipIf(process.getuid?.() === 0)("copes with a folder it may not list", async () => {
    const closed = await folder("closed");
    const gamePath = await folder("closed", "Game");
    await add(1, { configpath: "a" }, `game:\n  exe: ${gamePath}/g.exe\n`);
    await chmod(closed, 0o311);
    const games = read();
    await chmod(closed, 0o755);

    expect(games).toEqual([expect.objectContaining({ gamePath })]);
  });

  it("keeps the last known games while the database can't be read", async () => {
    await add(1, { directory: await folder("game"), configpath: "a" }, "game: {}\n");
    expect(read()).toHaveLength(1);

    db.exec("BEGIN EXCLUSIVE");
    expect(read()).toHaveLength(1);
    db.exec("ROLLBACK");
    db.exec("DELETE FROM games");
    expect(read()).toEqual([]);
  });

  it.each([
    ["the version set for all games", "", "wine:\n  version: shared\n", "shared"],
    ["Lutris' default", "", "", "umu-run"],
    ["a Proton version", "wine:\n  version: GE-Proton9-20\n", "", "umu-run"],
    ["the system's Wine", "wine:\n  version: system\n", "", "wine"],
    ["a custom Wine", "wine:\n  version: custom\n  custom_wine_path: /my/wine\n", "", "/my/wine"],
    ["a version that is gone", "wine:\n  version: removed\n", "", undefined],
  ])("runs tools with %s", async (_title, own, shared, expected) => {
    const custom = await folder("elsewhere");
    await writeFile(path.join(root, "lutris.conf"), `[lutris]\nrunner_dir = ${custom}\n`);
    const bin = path.join(await folder("elsewhere", "wine", "shared", "bin"), "wine");
    await writeFile(bin, "");
    await folder("runners");
    await writeFile(path.join(root, "runners", "wine.yml"), shared);
    await add(1, { directory: await folder("game"), configpath: "a" }, `game: {}\n${own}`);

    expect(read()[0].runner?.bin).toBe(expected === "shared" ? bin : expected);
  });
});
