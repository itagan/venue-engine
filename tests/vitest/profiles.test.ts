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
  createSceneViewer,
  resolveSceneConfig,
} from "../../packages/venue-renderer/src/profiles";

const doc: VenueDocument = {
  id: "v1",
  name: "Venue",
  schemaVersion: 2,
  floors: [{ id: "f1", name: "Floor 1", width: 20, depth: 20, elevation: 0 }],
  entities: [],
};

describe("profiles presets and pressure defaults", () => {
  beforeEach(() => {
    mockTrimCaches.mockClear();
    mockCreatePixiViewer.mockClear();
  });

  it("aligns meeting cacheBudget default with performance and supports field overrides", () => {
    const perf = resolveSceneConfig("performance");
    const meeting = resolveSceneConfig("meeting");

    expect(meeting.textureWarningBytes).toBe(24 * 1024 * 1024);
    expect(meeting.cacheBudget).toEqual(perf.cacheBudget);
    expect(meeting.cacheBudget).toEqual({
      overviewBytes: 4 * 1024 ** 2,
      rowBytes: 12 * 1024 ** 2,
      stampBytes: 2 * 1024 ** 2,
    });

    const overridden = resolveSceneConfig("meeting", {
      cacheBudget: { rowBytes: 8 * 1024 ** 2 },
    });
    expect(overridden.cacheBudget).toEqual({
      overviewBytes: 4 * 1024 ** 2,
      rowBytes: 8 * 1024 ** 2,
      stampBytes: 2 * 1024 ** 2,
    });
  });

  it("attaches default onTexturePressure trimming for performance and meeting presets", () => {
    createSceneViewer(doc, { preset: "performance" });
    const perfOpts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      onTexturePressure?: () => void;
    };
    expect(typeof perfOpts.onTexturePressure).toBe("function");
    perfOpts.onTexturePressure?.();
    expect(mockTrimCaches).toHaveBeenCalledTimes(1);

    createSceneViewer(doc, { preset: "meeting" });
    const meetingOpts = mockCreatePixiViewer.mock.calls[1]?.[1] as {
      onTexturePressure?: () => void;
    };
    expect(typeof meetingOpts.onTexturePressure).toBe("function");
    meetingOpts.onTexturePressure?.();
    expect(mockTrimCaches).toHaveBeenCalledTimes(2);
  });

  it("chains auto-trim before custom onTexturePressure by default for performance/meeting presets", () => {
    const order: string[] = [];
    mockTrimCaches.mockImplementationOnce(() => order.push("trim"));
    const customPressure = vi.fn(() => order.push("custom"));
    createSceneViewer(doc, {
      preset: "meeting",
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
      preset: "meeting",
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

    createSceneViewer(doc, { preset: "default" });
    const defaultOpts = mockCreatePixiViewer.mock.calls[1]?.[1] as {
      onTexturePressure?: (bytes: number) => void;
    };
    expect(defaultOpts.onTexturePressure).toBeUndefined();
  });

  it("supports enabling auto-trim explicitly on default preset", () => {
    const customPressure = vi.fn();
    createSceneViewer(doc, {
      preset: "default",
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

  it("deep-merges theme.room and per-role theme.features across config layers", () => {
    const merged = resolveSceneConfig(
      "meeting",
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
      const cfg = resolveSceneConfig("default", { overlayLabelMode: mode });
      expect(cfg.overlayLabelMode).toBe(mode);
    }

    expect(() =>
      resolveSceneConfig("default", {
        overlayLabelMode: "invalid" as "canvas",
      }),
    ).toThrow("场景配置无效");

    createSceneViewer(doc, {
      preset: "meeting",
      overlayLabelMode: "external",
    });
    const opts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      overlayLabelMode?: string;
    };
    expect(opts.overlayLabelMode).toBe("external");
  });
});
