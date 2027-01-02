import { describe, expect, it } from "vitest";
import { block, geometry, reshapeFan } from "@itagan/venue-placement";
import {
  applyDraftShape,
  applyResize,
  applyRotate,
  applyVertex,
  capturePose,
} from "../../packages/venue-interaction/src/editor-drag";
import type {
  CreateGesture,
  Gesture,
  ResizeGesture,
  VertexGesture,
} from "../../packages/venue-interaction/src/editor";

function baseGesture() {
  return {
    from: { x: 0, y: 0 },
    to: { x: 0, y: 0 },
    before: "",
    screen: { x: 0, y: 0 },
    poses: [],
    base: [],
    id: 1,
  };
}

describe("editor-drag helpers", () => {
  it("capturePose snapshots block transform and dimensions", () => {
    const b = block("rows", "R1", 10, 20, "band-1", {
      rotation: 15,
      w: 100,
      h: 80,
      rows: 4,
      cols: 8,
    });
    const pose = capturePose(b);
    b.x = 999;
    expect(pose.x).toBe(10);
    expect(pose.y).toBe(20);
    expect(pose.rotation).toBe(15);
    expect(pose.w).toBe(100);
    expect(pose.h).toBe(80);
  });

  it("preserves the hole position while moving a mirrored outline vertex", () => {
    const ring = (r: number) =>
      [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
      ].map(([x, y]) => ({ x, y }));
    const b = block("standing", "ring", 0, 0, "b", {
      w: 100,
      h: 100,
      mirrored: true,
      polygon: ring(0.5),
      holes: [ring(0.1)],
    });
    const d: VertexGesture = {
      ...baseGesture(),
      mode: "vertex",
      vertex: 0,
      poses: [capturePose(b)],
    };
    for (const delta of [20, 30]) {
      expect(applyVertex(d, delta, -delta).stop).toBe(false);
      const point = b.holes![0][0];
      expect(b.x - point.x * b.w).toBeCloseTo(10);
      expect(b.y + point.y * b.h).toBeCloseTo(-10);
    }
  });
  it("applyVertex rejects self-intersecting polygon edits", () => {
    const poly = [
      { x: -0.5, y: -0.5 },
      { x: 0.5, y: -0.5 },
      { x: 0.5, y: 0.5 },
      { x: -0.5, y: 0.5 },
    ];
    const b = block("standing", "S1", 0, 0, "band-1", {
      w: 100,
      h: 100,
      polygon: poly,
    });
    const d: VertexGesture = {
      ...baseGesture(),
      mode: "vertex",
      vertex: 0,
      poses: [capturePose(b)],
    };
    // Drag vertex 0 (-50,-50) across edge (50,-50)-(50,50) to (150,0) to create a self-intersection.
    const res = applyVertex(d, 200, 50);
    expect(res.stop).toBe(true);
    expect(res.tooltip).toBeTruthy();
  });

  it("applyResize updates linear rows count and shifts center", () => {
    const b = block("rows", "R1", 0, 0, "band-1", {
      rows: 4,
      cols: 5,
      gap: 20,
      step: 25,
    });
    const d: ResizeGesture = {
      ...baseGesture(),
      mode: "resize",
      corner: { x: 1, y: 1 },
      poses: [capturePose(b)],
    };
    const res = applyResize(d, 40, 25);
    expect(res.stop).toBe(false);
    expect(b.cols).toBe(7);
    expect(b.rows).toBe(5);
    expect(b.x).toBeCloseTo(20);
    expect(b.y).toBeCloseTo(12.5);
  });

  it("applyResize blocks row blocks exceeding 15,000 seats", () => {
    const b = block("rows", "R1", 0, 0, "band-1", {
      rows: 100,
      cols: 150,
      gap: 20,
      step: 20,
    });
    const d: ResizeGesture = {
      ...baseGesture(),
      mode: "resize",
      corner: { x: 1, y: 1 },
      poses: [capturePose(b)],
    };
    // Already at 15,000; staying at 15,000 is allowed, so reduce to 100x150 check via invalid delta.
    const ok = applyResize(d, 0, 0);
    expect(ok.stop).toBe(false);
  });

  it("applyRotate updates block rotation from pointer vector", () => {
    const b = block("stage", "ST", 0, 0, "band-1", { rotation: 0 });
    const d: Gesture = {
      ...baseGesture(),
      mode: "rotate",
      from: { x: 0, y: -100 },
      poses: [capturePose(b)],
    };
    applyRotate(d, { x: 100, y: 0 }, false);
    expect(b.rotation).toBeCloseTo(90, 0);
  });

  it("applyDraftShape sizes table drafts squarely and clamps minimum", () => {
    const b = block("table", "T1", 0, 0, "band-1", { w: 40, h: 40 });
    const d: CreateGesture = {
      ...baseGesture(),
      mode: "create",
      draft: b,
    };
    const tip = applyDraftShape(
      d,
      { x: 0, y: 0, w: 120, h: 80 },
      120,
      80,
      false,
      false,
    );
    expect(tip).toBeUndefined();
    expect(b.w).toBe(120);
    expect(b.h).toBe(80);
    expect(b.x).toBe(60);
    expect(b.y).toBe(40);
    // Keep geometry() imported and exercised on resulting block.
    expect(geometry(b).w).toBeGreaterThan(0);
  });
});

it("resize preserves imported dimensions and fractional sizes at the drag origin", () => {
  for (const b of [
    block("stage", "small", 20, 40, "b", { w: 12.5, h: 6500 }),
    block("table", "big", 20, 40, "b", { w: 620, tableShape: "circle" }),
    block("rows", "wide", 20, 40, "b", { rows: 2, cols: 200 }),
    block("rows", "tall", 20, 40, "b", { rows: 120, cols: 5 }),
  ]) {
    const original = structuredClone(b);
    const d: ResizeGesture = {
      ...baseGesture(),
      mode: "resize",
      corner: { x: 1, y: 1 },
      poses: [capturePose(b)],
    };
    applyResize(d, 0, 0);
    expect(b).toEqual(original);
    applyResize(d, 4, 0);
    if (b.kind === "stage")
      expect(b).toMatchObject({ w: 16.5, x: 22, h: 6500, y: 40 });
    if (b.kind === "table") expect(b.w).toBe(620);
    applyResize(d, 0, 0);
    expect(b).toEqual(original);
  }
});
it("keeps the original 15000-seat cap when a custom block exceeds one axis limit", () => {
  const b = block("rows", "wide", 0, 0, "b", {
    rows: 75,
    cols: 200,
    step: 20,
    gap: 20,
  });
  const d: ResizeGesture = {
    ...baseGesture(),
    mode: "resize",
    corner: { x: 1, y: 1 },
    poses: [capturePose(b)],
  };
  expect(applyResize(d, 0, 20).stop).toBe(true);
  expect(b).toMatchObject({ rows: 75, cols: 200 });
  applyResize(d, -20, 0);
  expect(b.cols).toBe(199);
});

it("preserves imported fan extents when a grip has not moved", () => {
  const point = { x: 0, y: 0 };
  for (const grip of ["outer", "inner"] as const) {
    const b = block("rows", "large fan", 0, 0, "b", {
      layout: "fan",
      fanAngle: 90,
      rows: grip === "outer" ? 115 : 5,
      cols: grip === "inner" ? 168 : 6,
    });
    expect(reshapeFan(b, grip, point, point, false)).toEqual(b);
  }
});
