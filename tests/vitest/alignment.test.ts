import { describe, expect, it } from "vitest";
import {
  createAlignmentIndex,
  snapBoxTranslation,
  snapPointToGuides,
} from "../../packages/venue-geometry/src/alignment";

describe("alignment guides and snapping", () => {
  const index = createAlignmentIndex(
    [
      {
        id: "t1",
        bounds: { minX: 4, maxX: 6, minY: 2, maxY: 4 },
        value: { name: "Table 1" },
      },
      {
        id: "t2",
        bounds: { minX: 10, maxX: 12, minY: 8, maxY: 10 },
        value: { name: "Table 2" },
      },
    ],
    8,
  );

  it("queries axis windows and spatial rectangles", () => {
    expect(index.queryAxisWindow("x", 3.5, 6.5).map((i) => i.id)).toEqual([
      "t1",
    ]);
    expect(
      index.queryRect({ minX: 9, maxX: 13, minY: 7, maxY: 11 }),
    ).toHaveLength(1);
  });

  it("snaps a moving box to a neighbor edge and emits guide lines", () => {
    const res = snapBoxTranslation(
      { minX: 4.15, maxX: 6.15, minY: 6, maxY: 8 },
      0,
      0,
      index,
      { snapTolerance: 0.25 },
    );
    expect(res.dx).toBeCloseTo(-0.15, 3);
    expect(res.guides.some((g) => g.axis === "x" && g.targetId === "t1")).toBe(
      true,
    );
  });

  it("snaps to outer bounds center when close", () => {
    const res = snapBoxTranslation(
      { minX: 8.85, maxX: 10.85, minY: 0, maxY: 2 },
      0,
      0,
      index,
      {
        bounds: { minX: 0, maxX: 20, minY: 0, maxY: 20 },
        snapTolerance: 0.25,
      },
    );
    expect(res.dx).toBeCloseTo(0.15, 3);
    expect(res.guides.some((g) => g.kind === "bounds-center")).toBe(true);
  });

  it("falls back to grid step when no guide matches and respects excludeIds", () => {
    const res = snapBoxTranslation(
      { minX: 4.15, maxX: 6.15, minY: 2, maxY: 4 },
      0,
      0,
      index,
      {
        excludeIds: new Set(["t1"]),
        snapTolerance: 0.25,
        gridStep: 0.5,
      },
    );
    expect(res.guides).toHaveLength(0);
    expect(res.dx).toBeCloseTo(-0.15, 3);
  });

  it("supports point snapping without mutating delta when snap=false", () => {
    const snapped = snapPointToGuides(10.1, 9.05, index, {
      snapTolerance: 0.25,
    });
    expect(snapped.x).toBe(10);
    expect(snapped.guides.length).toBeGreaterThan(0);

    const previewOnly = snapPointToGuides(10.1, 9.05, index, {
      snap: false,
      displayTolerance: 0.25,
    });
    expect(previewOnly.x).toBe(10.1);
    expect(previewOnly.guides.length).toBeGreaterThan(0);
  });
});

describe("alignment order and extreme ranges", () => {
  const item = (id: string, minX: number, maxX = minX) => ({
    id,
    bounds: { minX, maxX, minY: 1, maxY: 2 },
    value: id,
  });

  it("returns overlapping items once in first-bucket order for wide queries", () => {
    const data = [item("right", 12), item("left", -2, 5), item("left", 4, 6)];
    const index = createAlignmentIndex(data, 1);
    expect(index.queryAxisWindow("x", -1e20, 1e20)).toEqual([data[1], data[0]]);
    expect(index.queryAxisWindow("x", 3, 5)).toEqual([data[1]]);
    expect(index.queryAxisWindow("x", 5, 3)).toEqual([]);
  });

  it("handles large spans and cell numbers that cannot be incremented", () => {
    const data = [
      item("far", 1e20),
      item("wide", -1e20, 1e20),
      item("near", 1),
    ];
    const index = createAlignmentIndex(data, 1);
    expect(index.queryAxisWindow("x", 1, 1)).toEqual(data.slice(1));
    expect(index.queryAxisWindow("x", 1e20, 1e20)).toEqual(data.slice(0, 2));
    expect(index.queryRect({ minX: 1, maxX: 1, minY: 2, maxY: 2 })).toEqual([
      "wide",
      "near",
    ]);
  });

  it("prefers the moving center even when an earlier neighbor matches the moving edge", () => {
    const index = createAlignmentIndex(
      [item("first", 1), item("second", 3), item("third", 3)],
      8,
    );
    const result = snapBoxTranslation(
      { minX: 0, maxX: 4, minY: 5, maxY: 8 },
      1,
      2,
      index,
    );
    expect(result.guides).toEqual([
      {
        axis: "x",
        position: 3,
        from: 1,
        to: 10,
        kind: "target-center",
        targetId: "second",
        targetEdge: "center",
        movingEdge: "center",
      },
    ]);
  });
});
