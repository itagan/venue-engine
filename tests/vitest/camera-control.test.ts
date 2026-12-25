import { describe, expect, it } from "vitest";
import { toVenueDocument } from "@itagan/venue-engine";
import { block } from "@itagan/venue-engine/layout";
import { CameraContainer } from "../../packages/venue-renderer/src/camera";
import {
  computeFitSceneFrame,
  computeSceneWorldBounds,
} from "../../packages/venue-renderer/src/layer";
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
});
