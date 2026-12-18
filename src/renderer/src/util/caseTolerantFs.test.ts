import * as nodeFs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { caseTolerantFs, resolveExistingPath } from "./caseTolerantFs";

describe.skipIf(process.platform === "win32")("caseTolerantFs", () => {
  const fs = caseTolerantFs(nodeFs);
  let root: string;
  let real: string;

  beforeEach(() => {
    root = nodeFs.mkdtempSync(path.join(os.tmpdir(), "vortex-casefs-"));
    real = path.join(root, "Data", "Fallout3.esm");
    nodeFs.mkdirSync(path.dirname(real));
    nodeFs.writeFileSync(real, "master");
  });
  afterEach(() => nodeFs.rmSync(root, { recursive: true, force: true }));

  it("reads through sync, callback and promise functions", async () => {
    const wrong = path.join(root, "data", "fallout3.ESM");

    expect(fs.readFileSync(wrong, "utf8")).toBe("master");
    expect(await fs.promises.readFile(wrong, "utf8")).toBe("master");
    expect(
      await new Promise((resolve) => fs.readFile(wrong, "utf8", (_err, data) => resolve(data))),
    ).toBe("master");
    expect(fs.readdirSync(path.join(root, "DATA"))).toEqual(["Fallout3.esm"]);
  });

  it("accepts Windows separators", () => {
    expect(fs.readFileSync(`${root}/data\\fallout3.esm`, "utf8")).toBe("master");
  });

  it("writes to the existing file and folder instead of adding a second one", () => {
    fs.writeFileSync(path.join(root, "data", "FALLOUT3.esm"), "changed");
    fs.writeFileSync(path.join(root, "DATA", "New.esp"), "/not/a/path");

    expect(nodeFs.readdirSync(root)).toEqual(["Data"]);
    expect(nodeFs.readFileSync(real, "utf8")).toBe("changed");
    expect(nodeFs.readFileSync(path.join(root, "Data", "New.esp"), "utf8")).toBe("/not/a/path");
  });

  it("prefers an exact match", () => {
    nodeFs.writeFileSync(path.join(root, "Data", "fallout3.esm"), "exact");

    expect(fs.readFileSync(path.join(root, "Data", "fallout3.esm"), "utf8")).toBe("exact");
    expect(fs.readFileSync(real, "utf8")).toBe("master");
  });

  it("resolves both ends of a copy but still allows renaming only the case", () => {
    fs.copyFileSync(path.join(root, "data", "fallout3.esm"), path.join(root, "data", "Copy.esm"));
    expect(nodeFs.readdirSync(path.join(root, "Data")).sort()).toEqual([
      "Copy.esm",
      "Fallout3.esm",
    ]);

    fs.renameSync(real, path.join(root, "Data", "fallout3.esm"));
    expect(nodeFs.existsSync(path.join(root, "Data", "fallout3.esm"))).toBe(true);
    expect(nodeFs.existsSync(real)).toBe(false);
  });

  it("still reports a missing file", () => {
    expect(() => fs.statSync(path.join(root, "Data", "Oblivion.esm"))).toThrow(/ENOENT/);
    expect(resolveExistingPath(path.join(root, "data", "new", "x"))).toBe(
      path.join(root, "Data", "new", "x"),
    );
  });

  it("leaves constants, classes and relative paths alone", () => {
    expect(fs.constants.W_OK).toBe(nodeFs.constants.W_OK);
    expect(fs.Stats).toBeTypeOf("function");
    expect(fs.existsSync("SRC/nothing-here")).toBe(false);
  });

  it("renames only the case, whatever the spelling of the folder", () => {
    fs.renameSync(`${root}\\data\\fallout3.esm`, `${root}\\data\\FALLOUT3.esm`);
    expect(nodeFs.readdirSync(root)).toEqual(["Data"]);
    expect(nodeFs.readdirSync(path.join(root, "Data"))).toEqual(["FALLOUT3.esm"]);

    fs.renameSync(path.join(root, "DATA"), path.join(root, "data"));
    expect(nodeFs.readdirSync(root)).toEqual(["data"]);
  });

  it("resolves where a link goes, also with a relative target", () => {
    fs.symlinkSync("Fallout3.esm", path.join(root, "data", "Link.esm"));
    expect(nodeFs.readFileSync(path.join(root, "Data", "Link.esm"), "utf8")).toBe("master");
    expect(nodeFs.readlinkSync(path.join(root, "Data", "Link.esm"))).toBe("Fallout3.esm");

    const ensureLinkSync = vi.fn();
    caseTolerantFs({ ensureLinkSync }).ensureLinkSync(real, path.join(root, "data", "x"));
    expect(ensureLinkSync).toHaveBeenCalledWith(real, path.join(root, "Data", "x"));
  });

  it("notices a new file even if the folder's time of change is set back", async () => {
    const data = path.join(root, "Data");
    const past = new Date(Date.now() - 60_000);
    nodeFs.utimesSync(data, past, past);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(fs.existsSync(path.join(data, "late.esp"))).toBe(false);

    nodeFs.writeFileSync(path.join(data, "Late.esp"), "");
    nodeFs.utimesSync(data, past, past);
    expect(fs.existsSync(path.join(data, "late.esp"))).toBe(true);
  });

  it("renames only the case when the path has doubled separators", () => {
    fs.renameSync(`${root}//Data/Fallout3.esm`, path.join(root, "Data", "fallout3.esm"));
    expect(nodeFs.readdirSync(path.join(root, "Data"))).toEqual(["fallout3.esm"]);
  });
});
