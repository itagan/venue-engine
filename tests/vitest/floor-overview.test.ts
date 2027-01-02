import { it, expect } from "vitest";
import { projectFloorOverview } from "../../packages/venue-engine/src/scene";
import { contains } from "../../packages/venue-engine/src/space";
import type { VenueEntity } from "@itagan/venue-model";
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
