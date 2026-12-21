import { describe, expect, it } from "vitest";
import {
  computeFocusFrame,
  projectViewerLabels,
} from "../../packages/venue-renderer/src/viewer-labels";

describe("computeFocusFrame", () => {
  it("frames a world box inside available viewport with padding and bottom inset", () => {
    const frame = computeFocusFrame(
      { minX: 0, maxX: 200, minY: 0, maxY: 100 },
      800,
      600,
      { padding: 50, bottomInset: 100, maxZoom: 4 },
    );
    expect(frame.cx).toBeCloseTo(100);
    // availW = 700, availH = 400 -> scale = min(4, min(700/200, 400/100)) = 3.5
    expect(frame.scale).toBeCloseTo(3.5);
    expect(frame.cy).toBeCloseTo(50 + 50 / 3.5);
  });

  it("clamps available dimensions on tiny viewports to avoid negative scale", () => {
    const frame = computeFocusFrame(
      { minX: 0, maxX: 100, minY: 0, maxY: 100 },
      20,
      20,
      { padding: 48, bottomInset: 10, maxZoom: 2.8 },
    );
    expect(frame.scale).toBeGreaterThan(0);
    expect(Number.isFinite(frame.cx)).toBe(true);
    expect(Number.isFinite(frame.cy)).toBe(true);
  });
});

describe("projectViewerLabels", () => {
  it("projects visible seat, feature, and entity labels respecting floor and limit", () => {
    const labels = projectViewerLabels({
      floor: "f1",
      limit: 2,
      screenWidth: 400,
      screenHeight: 300,
      metersPerUnit: 1,
      visibleSeatOverlays: [["s1", { label: "A1" }]],
      getSeat: (id) =>
        id === "s1"
          ? {
              id: "s1",
              entityId: "e1",
              floorId: "f1",
              position: { x: 10, y: 0, z: 20 },
              rotation: 0,
            }
          : undefined,
      placeOwner: new Set(["s1"]),
      features: [
        {
          id: "feat1",
          floorId: "f1",
          name: "Stage",
          role: "landmark",
          position: { x: 50, y: 0, z: 50 },
          width: 10,
          depth: 10,
          height: 2,
        },
        {
          id: "feat2",
          floorId: "f2",
          name: "Other Floor",
          role: "landmark",
          position: { x: 50, y: 0, z: 50 },
          width: 10,
          depth: 10,
          height: 2,
        },
      ],
      entities: [
        {
          id: "e1",
          floorId: "f1",
          name: "Main",
          kind: "stage",
          position: { x: 100, y: 0, z: 100 },
          rotation: 0,
          width: 10,
          depth: 5,
          height: 1,
        },
      ],
      entityIndex: new Map([["e1", true]]),
      toGlobal: (p) => p,
    });

    expect(labels).toHaveLength(2);
    expect(labels[0]).toMatchObject({ id: "s1", text: "A1", kind: "seat" });
    expect(labels[1]).toMatchObject({
      id: "feat1",
      text: "Stage",
      kind: "feature",
    });
  });
});
