import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VenueDocument } from "../../packages/venue-renderer/src/viewer";

const mockTrimCaches = vi.fn();
const mockCreatePixiViewer = vi.fn(() => ({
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
}));

vi.mock("../../packages/venue-renderer/src/viewer", () => ({
  createPixiViewer: (...args: unknown[]) => mockCreatePixiViewer(...args),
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
  defineSceneProfile,
  listSceneProfiles,
  resolveSceneConfig,
} from "../../packages/venue-renderer/src/profiles";

const doc: VenueDocument = {
  id: "v1",
  name: "Venue",
  schemaVersion: 2,
  floors: [{ id: "f1", name: "Floor 1", width: 20, depth: 20, elevation: 0 }],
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
    expect(dense.cacheBudget?.releaseInactive).toBe(true);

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
    const compactOpts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      onTexturePressure?: () => void;
    };
    expect(typeof compactOpts.onTexturePressure).toBe("function");
    compactOpts.onTexturePressure?.();
    expect(mockTrimCaches).toHaveBeenCalledTimes(1);

    createSceneViewer(doc, { profile: "balanced" });
    const balancedOpts = mockCreatePixiViewer.mock.calls[1]?.[1] as {
      onTexturePressure?: () => void;
    };
    expect(typeof balancedOpts.onTexturePressure).toBe("function");
    balancedOpts.onTexturePressure?.();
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
    const chainedOpts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      onTexturePressure?: (bytes: number) => void;
    };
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
    const manualOpts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      onTexturePressure?: (bytes: number) => void;
    };
    expect(manualOpts.onTexturePressure).toBe(customPressure);
    manualOpts.onTexturePressure?.(99);
    expect(customPressure).toHaveBeenCalledWith(99);
    expect(mockTrimCaches).not.toHaveBeenCalled();

    createSceneViewer(doc, { profile: "auto" });
    const defaultOpts = mockCreatePixiViewer.mock.calls[1]?.[1] as {
      onTexturePressure?: (bytes: number) => void;
    };
    expect(defaultOpts.onTexturePressure).toBeUndefined();
  });

  it("supports enabling auto-trim explicitly on auto profile", () => {
    const customPressure = vi.fn();
    createSceneViewer(doc, {
      profile: "auto",
      autoTrimOnPressure: true,
      onTexturePressure: customPressure,
    });
    const opts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      onTexturePressure?: (bytes: number) => void;
    };
    opts.onTexturePressure?.(123);
    expect(mockTrimCaches).toHaveBeenCalledTimes(1);
    expect(customPressure).toHaveBeenCalledWith(123);
  });

  it("supports defineSceneProfile, listSceneProfiles, and entityRegistry hook composition", () => {
    defineSceneProfile("custom-arena", {
      grid: true,
      renderProfile: "compact",
      markers: { limit: 35 },
    });
    expect(listSceneProfiles()).toContain("custom-arena");
    const cfg = resolveSceneConfig("custom-arena");
    expect(cfg.grid).toBe(true);
    expect(cfg.renderProfile).toBe("compact");
    expect(cfg.markers?.limit).toBe(35);

    expect(() => defineSceneProfile("auto", { grid: true })).toThrow();

    const registry = createEntityRegistry({
      "x-booth": { draw2D: () => true },
    });
    const fallback = vi.fn(() => false);
    createSceneViewer(doc, {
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
    const opts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      overlayLabelMode?: string;
    };
    expect(opts.overlayLabelMode).toBe("external");
  });
});
