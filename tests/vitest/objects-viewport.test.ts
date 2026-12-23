import { describe, expect, it, vi } from "vitest";
import { VenueError } from "../../packages/venue-geometry/src/errors";
import {
  createObjectEditorViewport,
  OBJECT_EDITOR_MAX_ZOOM,
  OBJECT_EDITOR_MIN_ZOOM,
  shouldRefitOnResize,
} from "../../packages/venue-renderer/src/objects-viewport";
import type { CameraContainer } from "../../packages/venue-renderer/src/camera";
import type { ViewerBounds } from "../../packages/venue-renderer/src/viewer-types";

function makeMockView(screenW = 800, screenH = 600) {
  const state = { x: 0, y: 0, scale: 1 };
  const view = {
    position: {
      set(nx: number, ny: number) {
        state.x = nx;
        state.y = ny;
      },
    },
    get x() {
      return state.x;
    },
    get y() {
      return state.y;
    },
    scale: {
      get x() {
        return state.scale;
      },
      set(v: number) {
        state.scale = v;
      },
    },
    get center() {
      return {
        x: (screenW / 2 - state.x) / state.scale,
        y: (screenH / 2 - state.y) / state.scale,
      };
    },
    setZoom(next: number, keepCenter = false) {
      const c = view.center;
      state.scale = next;
      if (keepCenter) {
        state.x = screenW / 2 - c.x * next;
        state.y = screenH / 2 - c.y * next;
      }
    },
    moveCenter(cx: number, cy: number) {
      state.x = screenW / 2 - cx * state.scale;
      state.y = screenH / 2 - cy * state.scale;
    },
  };
  return view as unknown as CameraContainer;
}

function makeViewport(
  options: {
    active?: boolean;
    metersPerUnit?: number;
    entities?: Record<string, ViewerBounds>;
  } = {},
) {
  let active = options.active ?? true;
  const view = makeMockView(800, 600);
  const cancel = vi.fn();
  const draw = vi.fn();
  const entities = options.entities ?? {
    stage: { minX: -5, maxX: 5, minZ: -2, maxZ: 2 },
    vip: { minX: 10, maxX: 14, minZ: 6, maxZ: 10 },
  };
  const viewport = createObjectEditorViewport({
    view,
    getScreenSize: () => ({ width: 800, height: 600 }),
    getMetersPerUnit: () => options.metersPerUnit ?? 0.05,
    getEntityBounds: (id) => entities[id],
    requireActive: () => {
      if (!active) throw new VenueError("DISPOSED", "场景已释放");
    },
    cancel,
    draw,
  });
  return {
    viewport,
    view,
    cancel,
    draw,
    dispose: () => {
      active = false;
    },
  };
}

describe("objects-viewport primitives", () => {
  it("focusBounds centers world-meter bounds and cancels active gestures", () => {
    const { viewport, cancel, draw } = makeViewport();
    viewport.focusBounds(
      { minX: 10, maxX: 14, minZ: 6, maxZ: 10 },
      { padding: 40 },
    );
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledTimes(1);
    const vp = viewport.getViewport();
    expect(vp.center.x).toBeCloseTo(12, 5);
    expect(vp.center.z).toBeCloseTo(8, 5);
    expect(vp.scale).toBeGreaterThanOrEqual(OBJECT_EDITOR_MIN_ZOOM);
    expect(vp.scale).toBeLessThanOrEqual(OBJECT_EDITOR_MAX_ZOOM);
  });

  it("focusBounds clamps scale to [0.005, 10] and ignores non-finite bounds", () => {
    const { viewport, draw } = makeViewport({ metersPerUnit: 0.01 });
    viewport.focusBounds({ minX: 0, maxX: 10000, minZ: 0, maxZ: 10000 });
    expect(viewport.getViewport().scale).toBe(OBJECT_EDITOR_MIN_ZOOM);
    viewport.focusBounds(
      { minX: 0, maxX: 0.1, minZ: 0, maxZ: 0.1 },
      { maxZoom: 50 },
    );
    expect(viewport.getViewport().scale).toBe(OBJECT_EDITOR_MAX_ZOOM);
    const calls = draw.mock.calls.length;
    viewport.focusBounds({ minX: NaN, maxX: 1, minZ: 0, maxZ: 1 });
    expect(draw).toHaveBeenCalledTimes(calls);
  });

  it("focusEntity focuses existing entities and throws UNKNOWN_ENTITY otherwise", () => {
    const { viewport } = makeViewport();
    viewport.focusEntity("vip");
    expect(viewport.getViewport().center.x).toBeCloseTo(12, 5);
    expect(viewport.getViewport().center.z).toBeCloseTo(8, 5);
    expect(() => viewport.focusEntity("upstairs")).toThrow(
      expect.objectContaining({ code: "UNKNOWN_ENTITY" }),
    );
  });

  it("scale zooms around viewport center, clamps, and ignores invalid factors", () => {
    const { viewport, draw, cancel } = makeViewport();
    viewport.setViewport({ scale: 1, center: { x: 5, z: -3 } });
    draw.mockClear();
    cancel.mockClear();

    viewport.scale(2);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(viewport.getViewport().scale).toBeCloseTo(2, 5);
    expect(viewport.getViewport().center.x).toBeCloseTo(5, 5);
    expect(viewport.getViewport().center.z).toBeCloseTo(-3, 5);

    viewport.scale(0);
    viewport.scale(-1);
    viewport.scale(NaN);
    viewport.scale(Infinity);
    expect(draw).toHaveBeenCalledTimes(1);

    viewport.scale(100);
    expect(viewport.getViewport().scale).toBe(OBJECT_EDITOR_MAX_ZOOM);
    viewport.scale(0.00001);
    expect(viewport.getViewport().scale).toBe(OBJECT_EDITOR_MIN_ZOOM);
  });

  it("getViewport / setViewport round-trip and return independent copies", () => {
    const { viewport } = makeViewport();
    viewport.setViewport({ scale: 1.75, center: { x: -4.25, z: 9.5 } });
    const snap = viewport.getViewport();
    expect(snap.scale).toBeCloseTo(1.75, 5);
    expect(snap.center.x).toBeCloseTo(-4.25, 5);
    expect(snap.center.z).toBeCloseTo(9.5, 5);

    snap.center.x = 999;
    expect(viewport.getViewport().center.x).toBeCloseTo(-4.25, 5);

    viewport.setViewport({ scale: 0.5 });
    expect(viewport.getViewport().scale).toBeCloseTo(0.5, 5);
    expect(viewport.getViewport().center.x).toBeCloseTo(-4.25, 5);
    expect(viewport.getViewport().center.z).toBeCloseTo(9.5, 5);
  });

  it("throws DISPOSED on all methods after dispose", () => {
    const { viewport, dispose } = makeViewport();
    dispose();
    for (const fn of [
      () => viewport.getViewport(),
      () => viewport.setViewport({ scale: 1 }),
      () => viewport.scale(2),
      () => viewport.focusBounds({ minX: 0, maxX: 1, minZ: 0, maxZ: 1 }),
      () => viewport.focusEntity("vip"),
    ]) {
      expect(fn).toThrow(expect.objectContaining({ code: "DISPOSED" }));
    }
  });

  it("shouldRefitOnResize only returns true within 5% of fit scale", () => {
    expect(shouldRefitOnResize(1, 1)).toBe(true);
    expect(shouldRefitOnResize(1.04, 1)).toBe(true);
    expect(shouldRefitOnResize(1.06, 1)).toBe(false);
    expect(shouldRefitOnResize(0.5, 1)).toBe(false);
  });
});
