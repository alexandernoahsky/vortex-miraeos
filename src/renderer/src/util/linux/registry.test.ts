import { describe, expect, it } from "vitest";

import { withLinuxRegistry } from "./registry";

const UNINSTALL = "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\";

describe("withLinuxRegistry", () => {
  const registry = withLinuxRegistry({ other: 1 }, () => [
    { appid: "704450", gamePath: "/games/Neverwinter Nights" },
  ]);

  it("answers where Steam installed a game", () => {
    expect(
      registry.RegGetValue("HKEY_LOCAL_MACHINE", `${UNINSTALL}Steam App 704450`, "InstallLocation"),
    ).toEqual({ type: "REG_SZ", value: "/games/Neverwinter Nights" });
  });

  it.each([
    [`${UNINSTALL}Steam App 1`, "InstallLocation"],
    [`${UNINSTALL}Steam App 704450`, "DisplayName"],
    ["Software\\Maxis\\The Sims 4", "Install Dir"],
  ])("reports %s %s as not found", (key, name) => {
    expect(() => registry.RegGetValue("HKEY_LOCAL_MACHINE", key, name)).toThrow(
      expect.objectContaining({ code: "ENOENT" }),
    );
  });

  it("keeps the rest of the module", () => {
    expect(registry.other).toBe(1);
  });
});
