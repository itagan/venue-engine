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

  it("preserves caller-provided onTexturePressure and omits default for default preset", () => {
    const customPressure = vi.fn();
    createSceneViewer(doc, {
      preset: "meeting",
      onTexturePressure: customPressure,
    });
    const customOpts = mockCreatePixiViewer.mock.calls[0]?.[1] as {
      onTexturePressure?: () => void;
    };
    expect(customOpts.onTexturePressure).toBe(customPressure);
    customOpts.onTexturePressure?.();
    expect(customPressure).toHaveBeenCalledTimes(1);
    expect(mockTrimCaches).not.toHaveBeenCalled();

    createSceneViewer(doc, { preset: "default" });
    const defaultOpts = mockCreatePixiViewer.mock.calls[1]?.[1] as {
      onTexturePressure?: () => void;
    };
    expect(defaultOpts.onTexturePressure).toBeUndefined();
  });
});
