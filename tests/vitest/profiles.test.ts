import { seatLabelMotion } from "../../packages/venue-renderer/src/viewer-motion";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VenueDocument } from "../../packages/venue-renderer/src/viewer";
import type { PixiViewerOptions } from "../../packages/venue-renderer/src/viewer-types";

const mockTrimCaches = vi.fn();
const mockCreatePixiViewer = vi.fn(
  (_doc: VenueDocument, _options: PixiViewerOptions) => ({
    floorId: "f1",
    destroy: vi.fn(),
    trimCaches: mockTrimCaches,
    getSeat: vi.fn(),
    invalidate: vi.fn(),
    setLayerVisible: vi.fn(),
    setTheme: vi.fn(),
    setGrid: vi.fn(),
    hitTest: vi.fn(() => ({})),
    textureBudget: vi.fn(() => ({ status: "ready" })),
    visitTargets: vi.fn(),
  }),
);

vi.mock("../../packages/venue-renderer/src/viewer", () => ({
  createPixiViewer: (...args: [VenueDocument, PixiViewerOptions]) =>
    mockCreatePixiViewer(...args),
}));

vi.mock("pixi.js", () => {
  class MockContainer {
    eventMode = "auto";
    addChild<T>(child: T): T {
      return child;
    }
    destroyed = false;
    destroy() {
      this.destroyed = true;
    }
  }
  class MockGraphics extends MockContainer {
    clear() {
      return this;
    }
    roundRect() {
      return this;
    }
    fill() {
      return this;
    }
  }
  class MockText extends MockContainer {
    anchor = { set: vi.fn() };
    position = { set: vi.fn() };
    scale = { set: vi.fn(), x: 1 };
    style = { fill: "" };
    visible = true;
    text = "";
    width = 0;
  }
  class MockSprite extends MockContainer {
    anchor = { set: vi.fn() };
    position = { set: vi.fn() };
    angle = 0;
    alpha = 1;
    width = 0;
    height = 0;
    visible = true;
  }
  class MockTexture {}
  class MockImageSource {}
  return {
    Container: MockContainer,
    Graphics: MockGraphics,
    Text: MockText,
    Sprite: MockSprite,
    Texture: MockTexture,
    ImageSource: MockImageSource,
  };
});

import {
  createEntityRegistry,
  createSceneViewer,
  createSceneProfiles,
  resolveSceneConfig,
} from "../../packages/venue-renderer/src/profiles";

const doc: VenueDocument = {
  id: "v1",
  name: "Venue",
  schemaVersion: 2,
  coordinates: {
    unit: "m",
    up: "Y",
    plane: "XZ",
    rotation: "clockwise-degrees",
  },
  seats: [],
  floors: [{ id: "f1", name: "Floor 1", elevation: 0 }],
  entities: [],
};

describe("scale profiles, custom profiles, and pressure defaults", () => {
  beforeEach(() => {
    mockTrimCaches.mockClear();
    mockCreatePixiViewer.mockClear();
  });

  it("aligns balanced cacheBudget default with compact and supports field overrides", () => {
    const compact = resolveSceneConfig("compact");
    const balanced = resolveSceneConfig("balanced");
    const dense = resolveSceneConfig("high-density");

    expect(balanced.textureWarningBytes).toBe(24 * 1024 * 1024);
    expect(balanced.cacheBudget).toEqual(compact.cacheBudget);
    expect(balanced.cacheBudget).toEqual({
      overviewBytes: 4 * 1024 ** 2,
      rowBytes: 12 * 1024 ** 2,
      stampBytes: 2 * 1024 ** 2,
    });
    expect(dense.cacheBudget).toEqual({
      ...compact.cacheBudget,
      releaseInactive: true,
    });

    const overridden = resolveSceneConfig("balanced", {
      cacheBudget: { rowBytes: 8 * 1024 ** 2 },
    });
    expect(overridden.cacheBudget).toEqual({
      overviewBytes: 4 * 1024 ** 2,
      rowBytes: 8 * 1024 ** 2,
      stampBytes: 2 * 1024 ** 2,
    });
  });

  it("attaches default onTexturePressure trimming for compact, balanced, and high-density profiles", () => {
    createSceneViewer(doc, { profile: "compact" });
    const compactOpts = mockCreatePixiViewer.mock.calls[0]?.[1];
    expect(typeof compactOpts.onTexturePressure).toBe("function");
    compactOpts.onTexturePressure?.(42);
    expect(mockTrimCaches).toHaveBeenCalledTimes(1);

    createSceneViewer(doc, { profile: "balanced" });
    const balancedOpts = mockCreatePixiViewer.mock.calls[1]?.[1];
    expect(typeof balancedOpts.onTexturePressure).toBe("function");
    balancedOpts.onTexturePressure?.(42);
    expect(mockTrimCaches).toHaveBeenCalledTimes(2);
  });

  it("chains auto-trim before custom onTexturePressure by default for non-auto profiles", () => {
    const order: string[] = [];
    mockTrimCaches.mockImplementationOnce(() => order.push("trim"));
    const customPressure = vi.fn(() => order.push("custom"));
    createSceneViewer(doc, {
      profile: "balanced",
      onTexturePressure: customPressure,
    });
    const chainedOpts = mockCreatePixiViewer.mock.calls[0]?.[1];
    chainedOpts.onTexturePressure?.(42);
    expect(order).toEqual(["trim", "custom"]);
    expect(mockTrimCaches).toHaveBeenCalledTimes(1);
    expect(customPressure).toHaveBeenCalledWith(42);
  });

  it("allows disabling auto-trim with autoTrimOnPressure: false", () => {
    const customPressure = vi.fn();
    createSceneViewer(doc, {
      profile: "balanced",
      autoTrimOnPressure: false,
      onTexturePressure: customPressure,
    });
    const manualOpts = mockCreatePixiViewer.mock.calls[0]?.[1];
    expect(manualOpts.onTexturePressure).toBe(customPressure);
    manualOpts.onTexturePressure?.(99);
    expect(customPressure).toHaveBeenCalledWith(99);
    expect(mockTrimCaches).not.toHaveBeenCalled();

    createSceneViewer(doc, { profile: "auto" });
    const defaultOpts = mockCreatePixiViewer.mock.calls[1]?.[1];
    expect(defaultOpts.onTexturePressure).toBeUndefined();
  });

  it("supports enabling auto-trim explicitly on auto profile", () => {
    const customPressure = vi.fn();
    createSceneViewer(doc, {
      profile: "auto",
      autoTrimOnPressure: true,
      onTexturePressure: customPressure,
    });
    const opts = mockCreatePixiViewer.mock.calls[0]?.[1];
    opts.onTexturePressure?.(123);
    expect(mockTrimCaches).toHaveBeenCalledTimes(1);
    expect(customPressure).toHaveBeenCalledWith(123);
  });

  it("isolates registered data from mutations to the returned profile", () => {
    const profiles = createSceneProfiles();
    const profile = profiles.define("isolated", {
      markers: { limit: 8, styles: { vip: { color: "red" } } },
    });
    profile.markers!.limit = 9;
    profile.markers!.styles!.vip.color = "blue";
    expect(profiles.resolve("isolated").markers).toMatchObject({
      limit: 8,
      styles: { vip: { color: "red" } },
    });
  });

  it("supports defineSceneProfile, listSceneProfiles, and entityRegistry hook composition", () => {
    const profiles = createSceneProfiles();
    profiles.define("custom-arena", {
      grid: true,
      renderProfile: "compact",
      markers: { limit: 35 },
    });
    expect(profiles.list()).toContain("custom-arena");
    const cfg = profiles.resolve("custom-arena");
    expect(cfg.grid).toBe(true);
    expect(cfg.renderProfile).toBe("compact");
    expect(cfg.markers?.limit).toBe(35);

    expect(() => profiles.define("auto", { grid: true })).toThrow();

    const registry = createEntityRegistry({
      "x-booth": { draw2D: () => true },
    });
    const fallback = vi.fn(() => false);
    createSceneViewer(doc, {
      profiles,
      profile: "custom-arena",
      entityRegistry: registry,
      renderHooks: { drawEntity: fallback },
    });
    const opts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      renderHooks?: {
        drawEntity?: (ctx: { entity: { kind: string } }) => boolean | void;
      };
    };
    expect(
      opts.renderHooks?.drawEntity?.({ entity: { kind: "x-booth" } }),
    ).toBe(true);
    expect(fallback).not.toHaveBeenCalled();
    opts.renderHooks?.drawEntity?.({ entity: { kind: "stage" } });
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it("merges disabled appearance without retaining mutable inputs", () => {
    const disabled = { color: "#abcded", strike: true, showNote: false };
    const config = resolveSceneConfig(
      "balanced",
      { theme: { seat: { shape: "circle", disabled } } },
      { theme: { seat: { disabled: { strike: false } } } },
    );
    disabled.color = "#000000";
    expect(config.theme?.seat).toEqual({
      shape: "circle",
      disabled: { color: "#abcded", strike: false, showNote: false },
    });
  });

  it("deep-merges theme.room and per-role theme.features across config layers", () => {
    const merged = resolveSceneConfig(
      "balanced",
      {
        theme: {
          room: { fill: "#ffffff", strokeWidth: 2 },
          features: {
            zone: { fill: "#eff6ff", stroke: "#60a5fa" },
            entrance: { fill: "#dcfce7" },
          },
        },
      },
      {
        theme: {
          room: { stroke: "#334155" },
          features: {
            zone: { fillAlpha: 0.25 },
            exit: { fill: "#fee2e2" },
          },
        },
      },
    );

    expect(merged.theme?.room).toEqual({
      fill: "#ffffff",
      strokeWidth: 2,
      stroke: "#334155",
    });
    expect(merged.theme?.features).toEqual({
      zone: { fill: "#eff6ff", stroke: "#60a5fa", fillAlpha: 0.25 },
      entrance: { fill: "#dcfce7" },
      exit: { fill: "#fee2e2" },
    });
  });

  it("validates and forwards overlayLabelMode through resolveSceneConfig and createSceneViewer", () => {
    for (const mode of ["canvas", "external", "none"] as const) {
      const cfg = resolveSceneConfig("auto", { overlayLabelMode: mode });
      expect(cfg.overlayLabelMode).toBe(mode);
    }

    expect(() =>
      resolveSceneConfig("auto", {
        overlayLabelMode: "invalid" as "canvas",
      }),
    ).toThrow("场景配置无效");

    createSceneViewer(doc, {
      profile: "balanced",
      overlayLabelMode: "external",
    });
    const opts = mockCreatePixiViewer.mock.calls[0]?.[1];
    expect(opts.overlayLabelMode).toBe("external");
  });
});
it("scopes equal names, preserves explicit false and zero, and ignores undefined", () => {
  const a = createSceneProfiles(),
    b = createSceneProfiles();
  a.define("hall", {
    grid: true,
    minHitRadiusPx: 8,
    renderBackend: ["webgl", "canvas"],
  });
  b.define("hall", { grid: false });
  const cfg = a.resolve("hall", { grid: undefined, minHitRadiusPx: 0 });
  expect(cfg.grid).toBe(true);
  expect(cfg.minHitRadiusPx).toBe(0);
  expect(a.resolve("hall", { grid: false }).grid).toBe(false);
  expect(() => a.define("hall", {})).toThrow();
  a.clear();
  expect(() => a.resolve("hall")).toThrow();
  expect(b.resolve("hall").grid).toBe(false);
});

describe("viewer seat number motion", () => {
  it("keeps settle numbers throughout motion and allows selective overrides", () => {
    const modes = ["idle", "pan", "zoom", "transition"] as const;
    expect(
      modes.map(seatLabelMotion({ seatLabelPolicy: "settle" }).hidden),
    ).toEqual([false, false, false, false]);
    const lod = resolveSceneConfig(
      "compact",
      {
        lod: {
          seatLabelPolicy: "settle",
          hideSeatLabelsDuring: { pan: true, zoom: false },
        },
      },
      { lod: { hideSeatLabelsDuring: { transition: false } } },
    ).lod;
    expect(modes.map(seatLabelMotion(lod).hidden)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(
      modes.map(seatLabelMotion({ ...lod, seatLabelPolicy: "never" }).hidden),
    ).toEqual([true, true, true, true]);
    expect(
      modes.map(
        seatLabelMotion({ hideSeatLabelsDuring: { zoom: true } }).hidden,
      ),
    ).toEqual([false, false, true, false]);
  });
  it("rejects unknown motion keys and non-boolean overrides before merging", () => {
    for (const invalid of [
      null,
      true,
      [],
      { drag: true },
      { zoom: 0 },
      { pan: "false" },
    ]) {
      expect(() =>
        resolveSceneConfig(
          "auto",
          { lod: { hideSeatLabelsDuring: invalid as never } },
          { lod: { hideSeatLabelsDuring: { pan: true } } },
        ),
      ).toThrow();
    }
  });
});

it("restores entity capabilities and their order if a consumer rejects an update", () => {
  const registry = createEntityRegistry({
    "x-table": { version: 1 },
    "x-booth": { version: 2 },
  });
  const seen: string[][] = [];
  registry.subscribe(() => seen.push(registry.list()));
  const rejection = Error("entity is required by the mounted scene");
  const off = registry.subscribe(() => {
    if (registry.get("x-table")?.version !== 1) throw rejection;
  });

  expect(() => registry.unregister("x-table")).toThrow(rejection);
  expect(registry.list()).toEqual(["x-table", "x-booth"]);
  expect(seen).toEqual([["x-booth"], ["x-table", "x-booth"]]);
  expect(() => registry.register("x-table", { version: 2 })).toThrow(rejection);
  expect(registry.get("x-table")?.version).toBe(1);
  off();
  expect(registry.unregister("x-table")).toBe(true);
  expect(registry.list()).toEqual(["x-booth"]);
});

it("prevents a registry listener from committing a nested registration", () => {
  const registry = createEntityRegistry();
  registry.subscribe(() => {
    if (registry.has("x-table")) registry.register("x-booth", {});
  });
  expect(() => registry.register("x-table", {})).toThrow(
    expect.objectContaining({ code: "CONFLICT" }),
  );
  expect(registry.list()).toEqual([]);
});

it("notifies a resubscribing listener at most once per registry update", () => {
  const registry = createEntityRegistry();
  let calls = 0;
  function refresh() {
    if (++calls > 2) throw Error("repeated registry notification");
    off();
    off = registry.subscribe(refresh);
  }
  let off = registry.subscribe(refresh);
  registry.register("x-table", {});
  expect(calls).toBe(1);
  registry.unregister("x-table");
  expect(calls).toBe(2);
});

it("validates the progressive CPU budget across profiles", () => {
  for (const chunkPaintBudgetMs of [-1, 0, NaN, Infinity]) {
    expect(() =>
      resolveSceneConfig("compact", { lod: { chunkPaintBudgetMs } }),
    ).toThrow(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
  }
  expect(
    resolveSceneConfig("balanced", { lod: { chunkPaintBudgetMs: 2.5 } }).lod
      ?.chunkPaintBudgetMs,
  ).toBe(2.5);
});
