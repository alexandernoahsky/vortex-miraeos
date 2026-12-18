import { EventEmitter } from "node:events";

import { describe, expect, it, vi } from "vitest";

import type { IExtensionContext, ITestResult } from "../../types/api";
import init from "./index";

vi.mock("child_process", async (importOriginal) => {
  const execFile = () => {
    const child = new EventEmitter();
    setImmediate(() => child.emit("close", 150));
    return child;
  };
  const original = await importOriginal<object>();
  return { ...original, execFile, default: { ...original, execFile } };
});

describe.skipIf(process.platform !== "linux")("missing .NET on Linux", () => {
  it("names the runtime and package Linux needs, not the Windows desktop one", async () => {
    let check: () => PromiseLike<ITestResult>;
    init({
      api: {},
      once: vi.fn(),
      registerTest: (_id: string, _event: string, cb: typeof check) => {
        check = cb;
      },
    } as unknown as IExtensionContext);

    const result = await check();

    expect(result.description.short).toBe("Microsoft .NET Runtime 9 required");
    expect(result.description.long).toContain("dotnet-runtime-9.0");
    expect(result.description.long).not.toContain("Desktop Runtime");
    expect(result.automaticFix).toBeUndefined();
  });
});
