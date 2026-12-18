import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import Module from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import type { IRegisteredExtension } from "../types/extensions";
import installExtensionRequire from "./extensionRequire";

const webpackRequire = vi.hoisted(() => vi.fn((_id: string): unknown => undefined));
vi.mock("./webpack-hacks", () => ({ webpackRequireHack: webpackRequire }));
vi.mock("./Steam", () => ({
  default: { snapshot: () => ({ entries: [{ appid: "5", gamePath: "/games/five" }] }) },
}));
vi.mock("./linux/gamePaths", () => ({
  getExtensionPath: (extPath: string, id: string) => `${extPath}:${id}`,
}));
const getExtensionPaths = vi.hoisted(() => vi.fn((): Array<{ path: string }> => []));
vi.mock("../api", async () => ({
  fs: await import("node:fs"),
  util: { getVortexPath: () => "plain", other: "untouched" },
}));
vi.mock("../controls/ReactSelectWrap", () => ({}));
vi.mock("../ExtensionManager", () => ({ default: { getExtensionPaths } }));
vi.mock("./deprecatedApiUsage", () => ({
  deprecatedApiGet: (target: object, key: PropertyKey) => Reflect.get(target, key),
  makeCallerReporter: () => () => undefined,
}));

const extension = {
  name: "an-extension",
  path: "/extensions/an-extension",
} as IRegisteredExtension;

/** require(), as the extension's own code calls it once extensionRequire is installed. */
const requireFromExtension = (id: string) =>
  Module.prototype.require.call({ filename: `${extension.path}/index.js` }, id);

describe("extensionRequire", () => {
  const originalRequire = Module.prototype.require;

  afterEach(() => {
    Module.prototype.require = originalRequire;
  });

  it("gives an extension react-markdown as a component that is its own default", () => {
    installExtensionRequire(
      () => [extension],
      () => ({}),
    );

    const reactMarkdown = requireFromExtension("react-markdown");

    expect(reactMarkdown).toBeTypeOf("function");
    expect(reactMarkdown.default).toBe(reactMarkdown);
    expect(requireFromExtension("react-markdown")).toBe(reactMarkdown);
  });

  it.skipIf(process.platform === "win32")(
    "gives an extension file access that accepts any spelling",
    () => {
      getExtensionPaths.mockReturnValue([{ path: "/extensions" }]);
      const dir = mkdtempSync(join(tmpdir(), "vortex-extfs-"));
      onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
      writeFileSync(join(dir, "Fallout3.esm"), "master");
      installExtensionRequire(
        () => [extension],
        () => ({}),
      );

      const wrong = join(dir, "fallout3.esm");
      expect(requireFromExtension("fs").readFileSync(wrong, "utf8")).toBe("master");
      expect(requireFromExtension("node:fs").existsSync(wrong)).toBe(true);
      expect(requireFromExtension("@nexusmods/vortex-api").fs.readFileSync(wrong, "utf8")).toBe(
        "master",
      );
      // Vortex's own modules keep the plain one
      const own = Module.prototype.require.call({ filename: "/opt/vortex/renderer.js" }, "fs");
      expect(own.existsSync(wrong)).toBe(false);
    },
  );

  it("still finds the modules bundled with Vortex, with the same file access", () => {
    getExtensionPaths.mockReturnValue([{ path: "/extensions" }]);
    const bundled = { pathExistsSync: () => true };
    webpackRequire.mockReturnValueOnce(bundled);
    installExtensionRequire(
      () => [extension],
      () => ({}),
    );

    expect(requireFromExtension("fs-extra").pathExistsSync("/x")).toBe(true);
    expect(webpackRequire).toHaveBeenCalledWith("fs-extra");
  });

  it("gives an extension the folders of its game", () => {
    installExtensionRequire(
      () => [extension],
      () => ({}),
    );

    const { util } = requireFromExtension("@nexusmods/vortex-api");

    expect(util.getVortexPath("documents")).toBe("/extensions/an-extension:documents");
    expect(util.other).toBe("untouched");
  });

  it.skipIf(process.platform === "win32")(
    "answers an extension's registry lookup from the Steam library",
    () => {
      getExtensionPaths.mockReturnValue([{ path: "/extensions" }]);
      webpackRequire.mockReturnValueOnce({});
      installExtensionRequire(
        () => [extension],
        () => ({}),
      );

      const { RegGetValue } = requireFromExtension("winapi-bindings");

      expect(RegGetValue("HKEY_LOCAL_MACHINE", "x\\Steam App 5", "InstallLocation").value).toBe(
        "/games/five",
      );
    },
  );
});
