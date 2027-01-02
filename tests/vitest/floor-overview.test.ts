import { it, expect } from "vitest";
import { projectFloorOverview } from "../../packages/venue-engine/src/scene";
import { contains } from "../../packages/venue-engine/src/space";
import {
  block,
  toVenueDocument,
  type Plan,
  type VenueEntity,
} from "@itagan/venue-model";
const center = { x: 0, y: 0, z: 0 };
const base: VenueEntity = {
  id: "booth",
  floorId: "a",
  name: "Exhibit",
  kind: "object",
  position: center,
  width: 4,
  depth: 2,
  height: 1,
  rotation: 90,
};
const ring = (n: number) =>
  [
    [-n, -n],
    [n, -n],
    [n, n],
    [-n, n],
  ].map(([x, z]) => ({ x, y: 0, z }));
it("projects an empty-seat exhibit with world rings, holes, visibility and detached output", () => {
  const booth = { ...base, outline: ring(3), holes: [ring(1)] };
  const doc = {
    entities: [
      booth,
      { ...base, id: "hidden", layerId: "l" },
      { ...base, floorId: "b" },
    ],
    layers: [{ id: "l", name: "hidden", visible: false }],
  };
  const result = projectFloorOverview(doc, {
    floorId: "a",
    visibleOnly: true,
    padding: 1,
  });
  expect(result.viewBox).toEqual({ x: -4, z: -4, width: 8, depth: 8 });
  expect(result.items).toHaveLength(1);
  const { polygon, holes } = result.items[0].shape;
  expect(polygon[0].x).toBe(-3);
  expect(contains(polygon, center, holes)).toBe(false);
  polygon[0].x = 44;
  holes![0][0].x = 44;
  expect(booth.outline[0].x).toBe(-3);
  expect(booth.holes[0][0].x).toBe(-1);
  expect(projectFloorOverview(doc, { floorId: "absent" }).viewBox).toBeNull();
  expect(() =>
    projectFloorOverview(doc, { floorId: "a", padding: -1 }),
  ).toThrow();
});
it("rotates local table parts once, filters by intersecting bounds and keeps analytic circles", () => {
  const table = {
    ...base,
    kind: "table" as const,
    appearance: {
      color: "#121212",
      parts: [{ id: "arm", x: 3, z: 0, width: 2, depth: 1 }],
    },
  };
  const round = {
    ...base,
    id: "circle",
    width: 2,
    appearance: { color: "#121212", tableShape: "circle" },
  };
  const doc = { entities: [table, round] };
  const result = projectFloorOverview(doc, {
    floorId: "a",
    kinds: ["table"],
    range: { minX: 0, minZ: 4, maxX: 2, maxZ: 5 },
  });
  expect(result.items[0].shape.partId).toBe("arm");
  expect(result.viewBox?.width).toBeCloseTo(1);
  expect(result.viewBox?.z).toBeCloseTo(2);
  const all = projectFloorOverview(doc, { floorId: "a" });
  expect(all.items[1].shape.radius).toBe(1);
  expect(all.viewBox?.depth).toBe(5);
  expect(() =>
    projectFloorOverview(doc, {
      floorId: "a",
      range: { minX: 2, minZ: 0, maxX: 1, maxZ: 1 },
    }),
  ).toThrow();
});

it("projects mirrored concave Plan polygons with holes once in metric XZ and preserves U-shape table voids", () => {
  // Anonymous Sample 1: mirrored, rotated concave L-shape standing zone with an interior cutout.
  const concaveStanding = block("standing", "Concave Zone", 100, 0, "b1", {
    w: 200,
    h: 200,
    rotation: 90,
    mirrored: true,
    polygon: [
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ],
    holes: [
      [
        { x: -0.4, y: -0.4 },
        { x: -0.1, y: -0.4 },
        { x: -0.1, y: -0.1 },
        { x: -0.4, y: -0.1 },
      ],
    ],
  });
  const plan: Plan = {
    version: 1,
    id: "mirror-sample",
    name: "Mirror Sample",
    metersPerUnit: 0.05,
    bands: [{ id: "b1", name: "B1", color: "#123456" }],
    areas: [
      { id: "f1", name: "F1", elevation: 0, blocks: [concaveStanding] },
      { id: "f2", name: "Empty", elevation: 4, blocks: [] },
    ],
  };
  const projected = toVenueDocument(plan);
  const overview = projectFloorOverview(projected, { floorId: "f1" });
  expect(overview.items).toHaveLength(1);
  // Center is at (100 * 0.05, 0) = (5, 0), size 10m x 10m -> viewBox [0..10, -5..5].
  expect(overview.viewBox?.x).toBeCloseTo(0);
  expect(overview.viewBox?.z).toBeCloseTo(-5);
  expect(overview.viewBox?.width).toBeCloseTo(10);
  expect(overview.viewBox?.depth).toBeCloseTo(10);
  const { polygon, holes } = overview.items[0].shape;
  // Local (-0.25, -0.25) -> mirrored (+50, -50) -> rot 90 deg (+50, +50) -> world (150, 50) -> metric (7.5, 2.5): inside hole.
  expect(contains(polygon, { x: 7.5, z: 2.5 }, holes)).toBe(false);
  // Local (+0.25, +0.25) is the concave cutout -> mirrored (-50, +50) -> rot 90 (-50, -50) -> world (50, -50) -> metric (2.5, -2.5).
  expect(contains(polygon, { x: 2.5, z: -2.5 }, holes)).toBe(false);
  // Empty floor returns null viewBox and empty items.
  expect(projectFloorOverview(projected, { floorId: "f2" })).toEqual({
    items: [],
    viewBox: null,
  });

  // Anonymous Sample 2: 3-part rotated U-shape meeting table preserves its hollow center.
  const uTable: VenueEntity = {
    id: "u-1",
    floorId: "f1",
    name: "U Table",
    kind: "table",
    position: { x: 0, y: 0, z: 0 },
    width: 2.65,
    depth: 1.2,
    height: 0.75,
    rotation: 90,
    appearance: {
      color: "#445566",
      parts: [
        { id: "left", x: -1.2, z: 0, width: 0.25, depth: 1.2 },
        { id: "right", x: 1.2, z: 0, width: 0.25, depth: 1.2 },
        { id: "base", x: 0, z: 0.475, width: 2.65, depth: 0.25 },
      ],
    },
  };
  const uOverview = projectFloorOverview(
    { entities: [uTable] },
    { floorId: "f1" },
  );
  expect(uOverview.items.map((item) => item.shape.partId)).toEqual([
    "left",
    "right",
    "base",
  ]);
  for (const item of uOverview.items) {
    expect(contains(item.shape.polygon, { x: 0, z: 0 })).toBe(false);
  }
});
