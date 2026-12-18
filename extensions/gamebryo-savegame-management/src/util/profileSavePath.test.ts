import * as path from "path";

import { describe, expect, it } from "vitest";

import { iniSavePath } from "./profileSavePath";

describe("iniSavePath", () => {
  it("writes the Windows separators the game expects on every platform", () => {
    expect(iniSavePath(path.join("Saves", "abc") + path.sep)).toBe("Saves\\abc\\");
    expect(iniSavePath("Saves" + path.sep)).toBe("Saves\\");
  });
});
