import { describe, expect, it, vi } from "vitest";

vi.mock("pixi.js", () => ({
  Color: class {
    constructor(v: string) {
      if (v === "not-a-color") throw new Error("bad color");
    }
  },
}));

import {
  createObjectPreview,
  normalizePreviewShapes,
  type ObjectPreviewShape,
} from "../../packages/venue-renderer/src/object-preview";

function graphics() {
  const calls: [string, ...unknown[]][] = [];
  const g: Record<string, unknown> = { eventMode: "static", calls };
  for (const name of ["clear", "poly", "fill", "stroke", "moveTo", "lineTo"])
    g[name] = (...args: unknown[]) => {
      calls.push([name, ...args]);
      return g;
    };
  return g as unknown as {
    eventMode: string;
    calls: typeof calls;
  } & import("pixi.js").Graphics;
}
const count = (g: { calls: [string, ...unknown[]][] }, name: string) =>
  g.calls.filter(([n]) => n === name).length;

const rect: ObjectPreviewShape = {
  kind: "rect",
  x: 10,
  z: 20,
  width: 4,
  depth: 2,
};

describe("normalizePreviewShapes", () => {
  it("deep-copies valid shapes so host mutation cannot leak in", () => {
    const points = [
      { x: 0, z: 0 },
      { x: 1, z: 0 },
      { x: 0, z: 1 },
    ];
    const out = normalizePreviewShapes([
      { kind: "polygon", points },
      { kind: "circle", x: 0, z: 0, radius: 1, dash: [4, 2] },
    ]);
    points[0].x = 99;
    expect(out[0]).toMatchObject({
      kind: "polygon",
      points: [
        { x: 0, z: 0 },
        { x: 1, z: 0 },
        { x: 0, z: 1 },
      ],
    });
    expect(out[1].dash).toEqual([4, 2]);
  });
  it.each([
    [[{ kind: "rect", x: NaN, z: 0, width: 1, depth: 1 }]],
    [[{ kind: "rect", x: 0, z: 0, width: -1, depth: 1 }]],
    [[{ kind: "circle", x: 0, z: 0, radius: Infinity }]],
    [[{ kind: "polygon", points: [{ x: 0, z: 0 }] }]],
    [[{ kind: "polygon", points: [{ x: 0, z: 0 }, null, { x: 1, z: 1 }] }]],
    [[{ ...rect, fill: "not-a-color" }]],
    [[{ ...rect, fillAlpha: 2 }]],
    [[{ ...rect, strokeWidth: -1 }]],
    [[{ ...rect, dash: [0, 2] }]],
    [[{ ...rect, floorId: 3 }]],
    [[{ kind: "star" }]],
    [[null]],
  ])("rejects invalid input %#", (bad) => {
    expect(() =>
      normalizePreviewShapes(bad as unknown as ObjectPreviewShape[]),
    ).toThrow(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
  });
  it("rejects a non-array", () => {
    expect(() => normalizePreviewShapes({} as never)).toThrow();
  });
});

describe("createObjectPreview", () => {
  it("is not pickable", () => {
    const g = graphics();
    createObjectPreview(g);
    expect(g.eventMode).toBe("none");
  });
  it("draws nothing when empty and clears once after being emptied", () => {
    const g = graphics();
    const p = createObjectPreview(g);
    p.draw("f", 0.05, 1);
    expect(g.calls).toEqual([]);
    p.set([rect]);
    p.draw("f", 0.05, 1);
    p.set([]);
    g.calls.length = 0;
    p.draw("f", 0.05, 1);
    expect(count(g, "clear")).toBe(1);
    expect(p.size).toBe(0);
  });
  it("converts meters to drawing units and scales stroke by zoom", () => {
    const g = graphics();
    const p = createObjectPreview(g);
    p.set([{ ...rect, fill: "#f00", stroke: "#00f", strokeWidth: 2 }]);
    p.draw("f", 0.5, 2);
    const poly = g.calls.find(([n]) => n === "poly")![1] as {
      x: number;
      y: number;
    }[];
    expect(poly).toHaveLength(4);
    const xs = poly.map((v) => v.x),
      ys = poly.map((v) => v.y);
    expect(Math.min(...xs)).toBeCloseTo((10 - 2) / 0.5);
    expect(Math.max(...xs)).toBeCloseTo((10 + 2) / 0.5);
    expect(Math.min(...ys)).toBeCloseTo((20 - 1) / 0.5);
    const stroke = g.calls.find(([n]) => n === "stroke")![1] as {
      width: number;
    };
    expect(stroke.width).toBeCloseTo(1);
  });
  it("filters by floor and skips fill/stroke when null", () => {
    const g = graphics();
    const p = createObjectPreview(g);
    p.set([
      { ...rect, floorId: "other" },
      { ...rect, floorId: "f", fill: null, stroke: null },
    ]);
    p.draw("f", 1, 1);
    expect(count(g, "poly")).toBe(0);
    p.set([{ ...rect, floorId: "f", fill: null }]);
    g.calls.length = 0;
    p.draw("f", 1, 1);
    expect(count(g, "stroke")).toBe(1);
    expect(count(g, "fill")).toBe(0);
  });
  it("samples circles and draws dashed outlines as separate pen strokes", () => {
    const g = graphics();
    const p = createObjectPreview(g);
    p.set([{ kind: "circle", x: 0, z: 0, radius: 5, dash: [6, 4] }]);
    p.draw("f", 1, 1);
    const ring = g.calls.find(([n]) => n === "poly")![1] as unknown[];
    expect(ring).toHaveLength(48);
    expect(count(g, "moveTo")).toBeGreaterThan(5);
    expect(count(g, "lineTo")).toBeGreaterThan(5);
    expect(count(g, "stroke")).toBe(1);
  });
  it("keeps drawing with zero gaps and clears on demand", () => {
    const g = graphics();
    const p = createObjectPreview(g);
    p.set([{ ...rect, dash: [5, 0] }]);
    p.draw("f", 1, 1);
    expect(count(g, "lineTo")).toBeGreaterThan(0);
    p.clear();
    expect(p.size).toBe(0);
    expect(count(g, "clear")).toBeGreaterThanOrEqual(2);
  });
  it("keeps the previous set when a replacement is invalid", () => {
    const g = graphics();
    const p = createObjectPreview(g);
    p.set([rect]);
    expect(() => p.set([{ kind: "circle", x: 0, z: 0, radius: -1 }])).toThrow();
    expect(p.size).toBe(1);
  });
  it("skips redundant redraws when shapes, floor, scale, and zoom are unchanged", () => {
    const g = graphics();
    const p = createObjectPreview(g);
    p.set([{ ...rect, dash: true }]);
    p.draw("f", 0.5, 1);
    const firstCalls = g.calls.length;
    expect(firstCalls).toBeGreaterThan(0);
    // Repeated frame (pan/hover/selection) should be a no-op.
    p.draw("f", 0.5, 1);
    expect(g.calls).toHaveLength(firstCalls);
    // Zoom or shape change invalidates the cache and redraws.
    p.draw("f", 0.5, 2);
    expect(g.calls.length).toBeGreaterThan(firstCalls);
    const afterZoom = g.calls.length;
    p.set([{ ...rect, dash: true }]);
    p.draw("f", 0.5, 2);
    expect(g.calls.length).toBeGreaterThan(afterZoom);
  });
});
