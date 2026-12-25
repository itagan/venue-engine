import { describe, expect, it } from "vitest";
import { toVenueDocument } from "@itagan/venue-engine";
import { block } from "@itagan/venue-engine/layout";
import { CameraContainer } from "../../packages/venue-renderer/src/camera";
import { bindPointers } from "../../packages/venue-renderer/src/pointers";
import type { ViewerCameraOptions } from "../../packages/venue-renderer/src/theme";
import {
  computeFitSceneFrame,
  computeSceneWorldBounds,
} from "../../packages/venue-renderer/src/layer";
import { sanitizeFitOptions } from "../../packages/venue-renderer/src/viewer-camera";
import { projectDocument } from "../../packages/venue-renderer/src/project";

describe("runtime camera control and viewport metrics", () => {
  it("toggles wheel and trackpad pinch options dynamically on CameraContainer", () => {
    const cam = new CameraContainer();
    cam.resize(800, 600);
    const listeners = new Map<string, (e: unknown) => void>();
    const fakeCanvas = {
      addEventListener(type: string, fn: (e: unknown) => void) {
        listeners.set(type, fn);
      },
      removeEventListener() {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 800,
        height: 600,
      }),
    } as unknown as HTMLCanvasElement;

    cam.wheel(fakeCanvas, { wheel: true, trackpadPinch: true });
    const onWheel = listeners.get("wheel")!;
    const makeWheelEvent = (ctrlKey: boolean, deltaY = -100) => ({
      ctrlKey,
      deltaY,
      clientX: 400,
      clientY: 300,
      preventDefault() {},
    });

    onWheel(makeWheelEvent(false));
    expect(cam.scale.x).toBeGreaterThan(1);
    const afterWheel = cam.scale.x;

    cam.setWheelOptions({ wheel: false, trackpadPinch: true });
    onWheel(makeWheelEvent(false));
    expect(cam.scale.x).toBe(afterWheel);

    onWheel(makeWheelEvent(true));
    expect(cam.scale.x).toBeGreaterThan(afterWheel);

    cam.setWheelOptions({ wheel: false, trackpadPinch: false });
    const lockedScale = cam.scale.x;
    onWheel(makeWheelEvent(true));
    expect(cam.scale.x).toBe(lockedScale);
  });

  it("computes scene world bounds and fit frame with bottomInset and padding", () => {
    const doc = toVenueDocument({
      version: 1,
      id: "cam-test",
      name: "Cam Test",
      metersPerUnit: 0.05,
      bands: [{ id: "std", name: "Std", color: "#2b8a78" }],
      areas: [
        {
          id: "f1",
          name: "Hall",
          elevation: 0,
          blocks: [block("rows", "A", 0, 0, "std", { rows: 4, cols: 8 })],
        },
      ],
    });
    const projected = projectDocument(doc);
    const shapes = projected.floors.get("f1") ?? [];
    const bounds = computeSceneWorldBounds(shapes);
    expect(bounds.maxX - bounds.minX).toBeGreaterThan(0);
    expect(bounds.maxY - bounds.minY).toBeGreaterThan(0);

    const fakeApp = { screen: { width: 390, height: 700 } } as never;
    const frameNoInset = computeFitSceneFrame(fakeApp, shapes, undefined, {
      padding: 16,
      bottomInset: 0,
    });
    const frameWithInset = computeFitSceneFrame(fakeApp, shapes, undefined, {
      padding: 16,
      bottomInset: 180,
    });
    expect(frameWithInset.scale).toBeLessThanOrEqual(frameNoInset.scale);
    expect(frameWithInset.cy).toBeGreaterThan(frameNoInset.cy);
  });

  it("gates pan and two-finger touchPinch dynamically via bindPointers getCameraOptions", () => {
    const cam = new CameraContainer();
    cam.resize(400, 400);
    const listeners = new Map<string, (e: unknown) => void>();
    const fakeCanvas = {
      style: { touchAction: "" },
      addEventListener(type: string, fn: (e: unknown) => void) {
        listeners.set(type, fn);
      },
      removeEventListener() {},
      hasPointerCapture: () => false,
      setPointerCapture() {},
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 400,
      }),
    } as unknown as HTMLCanvasElement;

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      addEventListener() {},
      removeEventListener() {},
    };
    try {
      const camOpts: ViewerCameraOptions = { pan: false, zoom: false };
      const binding = bindPointers(fakeCanvas, cam, () => {}, {
        getCameraOptions: () => camOpts,
      });

      const down = listeners.get("pointerdown")!;
      const move = listeners.get("pointermove")!;
      const up = listeners.get("pointerup")!;

      // Single-finger drag blocked when pan: false
      down({
        pointerId: 1,
        pointerType: "touch",
        clientX: 100,
        clientY: 100,
        button: 0,
        isPrimary: true,
        isTrusted: true,
      });
      move({
        pointerId: 1,
        pointerType: "touch",
        clientX: 140,
        clientY: 140,
        button: 0,
      });
      expect(cam.x).toBe(0);
      expect(cam.y).toBe(0);
      up({
        pointerId: 1,
        pointerType: "touch",
        clientX: 140,
        clientY: 140,
        button: 0,
      });

      // Two-finger pinch blocked when zoom: false
      down({
        pointerId: 1,
        pointerType: "touch",
        clientX: 100,
        clientY: 100,
        button: 0,
        isPrimary: true,
        isTrusted: true,
      });
      down({
        pointerId: 2,
        pointerType: "touch",
        clientX: 200,
        clientY: 100,
        button: 0,
        isPrimary: false,
        isTrusted: true,
      });
      move({
        pointerId: 2,
        pointerType: "touch",
        clientX: 300,
        clientY: 100,
        button: 0,
      });
      expect(cam.scale.x).toBe(1);
      up({
        pointerId: 1,
        pointerType: "touch",
        clientX: 100,
        clientY: 100,
        button: 0,
      });
      up({
        pointerId: 2,
        pointerType: "touch",
        clientX: 300,
        clientY: 100,
        button: 0,
      });

      // Dynamically enable pan & zoom without re-mounting
      camOpts.pan = true;
      camOpts.zoom = true;
      down({
        pointerId: 3,
        pointerType: "touch",
        clientX: 100,
        clientY: 100,
        button: 0,
        isPrimary: true,
        isTrusted: true,
      });
      down({
        pointerId: 4,
        pointerType: "touch",
        clientX: 200,
        clientY: 100,
        button: 0,
        isPrimary: false,
        isTrusted: true,
      });
      move({
        pointerId: 4,
        pointerType: "touch",
        clientX: 300,
        clientY: 100,
        button: 0,
      });
      expect(cam.scale.x).toBeGreaterThan(1);
      binding.destroy();
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it("ignores DOM Event objects and clamps invalid numeric fields in sanitizeFitOptions", () => {
    expect(sanitizeFitOptions(undefined)).toBeUndefined();
    const pointerEventLike = {
      isTrusted: true,
      currentTarget: {},
      type: "click",
    } as unknown as Parameters<typeof sanitizeFitOptions>[0];
    expect(sanitizeFitOptions(pointerEventLike)).toBeUndefined();

    expect(
      sanitizeFitOptions({
        padding: -8,
        bottomInset: Number.NaN,
        maxZoom: 0,
        durationMs: -120,
      }),
    ).toEqual({
      padding: 0,
      durationMs: 0,
    });

    expect(
      sanitizeFitOptions({
        padding: 24,
        bottomInset: 100,
        maxZoom: 2,
        durationMs: 260,
        bounds: { minX: -10, maxX: 10, minZ: -6, maxZ: 6 },
      }),
    ).toEqual({
      padding: 24,
      bottomInset: 100,
      maxZoom: 2,
      durationMs: 260,
      bounds: { minX: -10, maxX: 10, minZ: -6, maxZ: 6 },
    });

    // Invalid bounds (min > max or NaN) are dropped
    expect(
      sanitizeFitOptions({
        padding: 16,
        bounds: { minX: 10, maxX: -10, minZ: 0, maxZ: 5 },
      }),
    ).toEqual({ padding: 16 });

    // computeFitSceneFrame merges extra bounds with scene shapes
    const fakeApp = {
      screen: { width: 800, height: 600 },
    } as unknown as Parameters<typeof computeFitSceneFrame>[0];
    const baseFrame = computeFitSceneFrame(fakeApp, []);
    const expandedFrame = computeFitSceneFrame(fakeApp, [], undefined, {
      bounds: { minX: -500, maxX: 500, minZ: -300, maxZ: 300 },
    });
    expect(expandedFrame.scale).toBeLessThan(baseFrame.scale);
    expect(expandedFrame.cx).toBe(0);
  });
});
