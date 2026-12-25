import { describe, expect, it } from "vitest";
import {
  initPixiAppWithFallback,
  resolveBackendChain,
} from "../../packages/venue-renderer/src/render-adapter";

describe("multi-backend render adapter", () => {
  it("resolves auto, single, and custom backend preference chains", () => {
    expect(resolveBackendChain()).toEqual(["webgl", "canvas"]);
    expect(resolveBackendChain("auto")).toEqual(["webgl", "canvas"]);
    expect(resolveBackendChain("webgl")).toEqual(["webgl"]);
    expect(resolveBackendChain("canvas")).toEqual(["canvas"]);
    expect(
      resolveBackendChain(["webgpu", "webgl", "webgpu", "canvas"]),
    ).toEqual(["webgpu", "webgl", "canvas"]);
  });

  it("falls back from failing webgl to canvas in auto mode and records fallbackFrom", async () => {
    const tried: string[] = [];
    const fakeApp = {
      async init(opts: { preference: string; antialias: boolean }) {
        tried.push(opts.preference);
        if (opts.preference === "webgl") {
          throw new Error("WebGL disabled by policy");
        }
        expect(opts.antialias).toBe(false);
      },
    } as never;

    const info = await initPixiAppWithFallback(fakeApp, {
      compact: false,
      resolution: 2,
      preference: "auto",
    });
    expect(tried).toEqual(["webgl", "canvas"]);
    expect(info).toEqual({
      backend: "canvas",
      fallbackFrom: ["webgl"],
      reason: "WebGL disabled by policy",
    });
  });

  it("throws when strict single backend fails", async () => {
    const fakeApp = {
      async init() {
        throw new Error("No WebGL context");
      },
    } as never;
    await expect(
      initPixiAppWithFallback(fakeApp, {
        compact: false,
        resolution: 1,
        preference: "webgl",
      }),
    ).rejects.toThrow("No WebGL context");
  });
});
