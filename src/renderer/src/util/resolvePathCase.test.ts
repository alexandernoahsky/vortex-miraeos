import * as fs from "node:fs";
import * as path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir, writeInto } from "../test-utils/tempDir";
import { resolveFileCase, resolvePathCase } from "./resolvePathCase";

describe("resolveFileCase", () => {
  it("finds a file spelled with different case", async () => {
    const dir = await makeTempDir("resolve-case-");
    await writeInto(dir, "Plugins.txt");

    expect(await resolveFileCase(dir, "plugins.txt")).toBe(path.join(dir, "Plugins.txt"));
  });

  it("keeps the requested spelling when nothing matches", async () => {
    const dir = await makeTempDir("resolve-case-");

    expect(await resolveFileCase(dir, "plugins.txt")).toBe(path.join(dir, "plugins.txt"));
  });

  it("uses one file when both spellings exist", async () => {
    const dir = await makeTempDir("resolve-case-");
    await writeInto(dir, "plugins.txt");
    await writeInto(dir, "Plugins.txt");

    const lower = await resolveFileCase(dir, "plugins.txt");
    expect(await resolveFileCase(dir, "Plugins.txt")).toBe(lower);
    expect(fs.existsSync(lower)).toBe(true);
  });
});

describe("resolvePathCase", () => {
  it("matches every folder along the way", async () => {
    const dir = await makeTempDir("resolve-case-");
    await writeInto(dir, "SKSE/Plugins/Some.dll");

    expect(await resolvePathCase(dir, "skse\\plugins\\some.dll")).toBe(
      path.join("SKSE", "Plugins", "Some.dll"),
    );
  });
});
