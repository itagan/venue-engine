import { extractRoutingLayout } from "../../packages/venue-engine/src/routing";
import { expect, it } from "vitest";
import {
  block,
  readPlan,
  toVenueDocument,
  syncVenueDocumentFromPlan,
  type Plan,
  type VenueSpatialFeature,
} from "@itagan/venue-model";
import { validateVenueDocument } from "@itagan/venue-model/viewer";
import {
  createEditor,
  createEditorProjection,
  createPlanProjection,
  createFeatureTool,
  featurePolygon,
} from "../../packages/venue-engine/src/core";
import { hitSpatialFeature } from "../../packages/venue-renderer/src/viewer-space";
import { drawSpatialFeatures } from "../../packages/venue-renderer/src/spatial-layer";
import { drawDashedPolygon } from "../../packages/venue-renderer/src/dashes";
import type { Graphics } from "pixi.js";
function zone(): VenueSpatialFeature {
  return {
    id: "z",
    name: "Z",
    role: "zone",
    position: { x: 0, y: 0, z: 0 },
    width: 4,
    depth: 2,
    rotation: 0,
    floorId: "f",
    style: { stroke: "#123456", dashed: false },
  };
}
function plan(): Plan {
  return {
    id: "p",
    version: 1,
    name: "P",
    bands: [{ id: "a", name: "A", color: "#888888" }],
    metersPerUnit: 0.05,
    areas: [
      {
        id: "f",
        name: "F",
        elevation: 0,
        blocks: [block("rows", "A", 0, 0, "a", { rows: 1, cols: 2 })],
      },
      { id: "g", name: "G", elevation: 3, blocks: [] },
    ],
  };
}

it("preserves legacy plans and detaches document features across projection paths", () => {
  const p = plan();
  expect(toVenueDocument(p)).not.toHaveProperty("features");
  const editor = createEditor(p),
    projection = createEditorProjection(editor);
  const original = projection.document;
  const f = zone();
  editor.setFeature(f.id, f);
  const saved = projection.document;
  expect(saved.features).toEqual([f]);
  expect(saved.seats).toBe(original.seats);
  expect(saved.entities).toBe(original.entities);
  expect(Object.isFrozen(saved.features![0].style)).toBe(true);
  editor.undo();
  expect(projection.document).not.toHaveProperty("features");
  expect(projection.document.seats).toBe(original.seats);
  editor.redo();
  expect(projection.document.seats).toBe(original.seats);
  f.position.x = 23;
  expect(saved.features![0].position.x).toBe(0);
  editor.edit(() => {
    editor.plan.value.features![0].position.x = 3;
    editor.area.value.blocks[0].x += 1;
  });
  expect(projection.document.features![0].position.x).toBe(3);
  expect(projection.document.seats).not.toBe(original.seats);
  expect(projection.document).toEqual(toVenueDocument(editor.plan.value));
  const first = toVenueDocument(editor.plan.value, editor.geometryRevision);
  editor.edit(() => {
    editor.area.value.blocks[0].x += 2;
  });
  const next = syncVenueDocumentFromPlan(
    first,
    editor.plan.value,
    editor.lastChange!,
  );
  expect(next.features).toEqual(first.features);
  expect(next.features).not.toBe(editor.plan.value.features);
  editor.newArea(true);
  expect(editor.plan.value.features).toHaveLength(2);
  expect(editor.plan.value.features![1].id).not.toBe(f.id);
  editor.dropArea();
  expect(editor.plan.value.features).toHaveLength(1);
  editor.setFeature("z", null);
  expect(projection.document.features).toEqual([]);
  editor.undo();
  expect(projection.document.features).toHaveLength(1);
  editor.redo();
  expect(projection.document.features).toEqual([]);
  projection.dispose();
  const other = plan();
  other.features = [{ ...zone(), floorId: "g" }];
  const bridge = createPlanProjection(other);
  expect(
    bridge.replace(bridge.document, other.areas[0].blocks).features,
  ).toEqual(other.features);
});
it("rejects duplicates, dangling floors and unsafe styles in Plan and Viewer", () => {
  for (const features of [
    [zone(), zone()],
    [{ ...zone(), floorId: "bad" }],
    ...[
      { dashPx: 0 },
      { gapPx: -1 },
      { fillAlpha: 2 },
      { strokeWidth: Infinity },
    ].map((style) => [{ ...zone(), style }]),
  ]) {
    expect(
      validateVenueDocument({ ...toVenueDocument(plan()), features }),
    ).toContain("空间要素");
    expect(() => toVenueDocument({ ...plan(), features })).toThrow();
  }
  const ed = createEditor(plan());
  expect(() => ed.setFeature("bad", { ...zone(), depth: 0 })).toThrow();
  expect(ed.plan.value.features).toBeUndefined();
  ed.setFeature("z", { ...zone(), locked: true });
  expect(() => ed.setFeature("z", null)).toThrow();
  const unlocked = { ...zone(), locked: false };
  for (const extra of [
    { width: 10 },
    { floorId: "g" },
    { style: { dashed: true } },
    { rotation: 30 },
  ]) {
    expect(() => ed.setFeature("z", { ...unlocked, ...extra })).toThrow(
      /已锁定/,
    );
  }
  ed.setFeature("z", unlocked);
  expect(ed.plan.value.features![0].locked).toBe(false);
  ed.undo();
  expect(ed.plan.value.features![0].locked).toBe(true);
  ed.redo();
  ed.setFeature("z", null);
  expect(ed.plan.value.features).toEqual([]);
});
it("draws, moves and resizes with one undo per gesture, including rotated axes and cancellation", () => {
  const ed = createEditor(plan());
  const draw = createFeatureTool(ed, {
    mode: "draw",
    create: () => ({ role: "zone", id: "z", name: "Z" }),
  });
  const origin = { x: 0, z: 0 };
  draw.start(origin);
  draw.move({ x: 1, z: 1 });
  draw.end({ x: 4, z: 2 });
  const read = () => ed.plan.value.features![0];
  expect(read()).toMatchObject({
    width: 4,
    depth: 2,
    position: { x: 2, z: 1 },
  });
  expect(ed.past.value).toHaveLength(1);
  const move = createFeatureTool(ed, { mode: "move", id: "z" });
  move.start(origin);
  move.move({ x: 5, z: -2 });
  expect(read().position.x).toBe(7);
  move.cancel();
  expect(read().position.x).toBe(2);
  ed.setFeature("z", { ...read(), rotation: 90 });
  const resize = createFeatureTool(ed, { mode: "resize", id: "z" });
  resize.start({ x: 1, z: 3 });
  resize.end({ x: 0, z: 5 });
  expect(read()).toMatchObject({
    width: 6,
    depth: 3,
    position: { x: 1.5, z: 2 },
  });
  ed.undo();
  expect(read().width).toBe(4);
});
it("merges feature styles over role defaults with CSS pixel dashes at any zoom", () => {
  for (const scale of [1, 2.5]) {
    const strokes: { color: string; width: number }[] = [],
      lines: number[] = [];
    let pen = 0;
    const graphics = {
      clear() {},
      moveTo(x: number) {
        pen = x;
        return this;
      },
      lineTo(x: number) {
        lines.push(Math.abs(x - pen));
        pen = x;
        return this;
      },
      closePath() {},
      stroke(s: (typeof strokes)[number]) {
        strokes.push(s);
      },
    };
    const g = graphics as unknown as Graphics;
    drawSpatialFeatures(
      g,
      [{ ...zone(), id: "a", style: { dashPx: 6, gapPx: 2 } }, zone()],
      "f",
      true,
      0.05,
      scale,
      {
        features: {
          zone: { fillAlpha: 0, stroke: "red", strokeWidth: 2, dashed: true },
        },
      },
    );
    expect(strokes.map((s) => s.color)).toEqual(["red", "#123456"]);
    expect(strokes[1].width * scale).toBe(2);
    expect(lines[0] * scale).toBeCloseTo(6);
    expect(() =>
      drawDashedPolygon(
        g,
        [
          { x: 0, y: 0 },
          { x: 2, y: 0 },
        ],
        0,
        0,
      ),
    ).toThrow();
  }
});

it("retains seat geometry only for feature-only previews and handles rollback", () => {
  const ed = createEditor(plan());
  const view = createEditorProjection(ed);
  const base = view.document;
  const tool = createFeatureTool(ed, {
    mode: "draw",
    create: () => ({ id: "z", role: "zone", name: "Z" }),
  });
  tool.start({ x: 0, z: 0 });
  for (const x of [1, 2, 3]) {
    tool.move({ x, z: 2 });
    expect(view.document.seats).toBe(base.seats);
    expect(view.document.features![0].width).toBe(x);
  }
  tool.cancel();
  expect(view.document).toEqual(base);
  expect(view.document.seats).toBe(base.seats);
  ed.setFeature("z", zone());
  ed.edit(() => {
    ed.area.value.blocks[0].x += 40;
  });
  expect(view.document).toEqual(toVenueDocument(ed.exportPlan()));
  expect(view.document.seats).not.toBe(base.seats);
  view.dispose();
  ed.destroy();
});

const path = [
  { x: 0, z: 0 },
  { x: 4, z: 0 },
  { x: 4, z: 1 },
  { x: 1, z: 1 },
  { x: 1, z: 3 },
  { x: 0, z: 3 },
];
it("uses world vertices for concave fill, edge-only picking and serialization", () => {
  const poly = featurePolygon(path, 0, 90)!;
  expect(poly.width).toBeCloseTo(3);
  expect(poly.depth).toBeCloseTo(4);
  const f = {
    ...zone(),
    ...poly,
    style: { fillAlpha: 0, dashed: true },
    showLabel: false,
  };
  const doc = toVenueDocument({ ...plan(), features: [f] });
  expect(JSON.parse(JSON.stringify(doc.features))).toEqual([f]);
  expect(doc.features![0].outline).not.toBe(f.outline);
  const hit = (x: number, y: number) =>
    hitSpatialFeature([f], "f", { x, y }, 0.5)?.featureId;
  expect(hit(1, 4)).toBe("z");
  expect(hit(5, 4)).toBeUndefined();
  expect(hit(2, 3)).toBe("z");
  const edge = { ...f, edgeOnly: true };
  expect(hitSpatialFeature([edge], "f", { x: 0.5, y: 2 }, 1)).toBeUndefined();
  expect(hitSpatialFeature([edge], "f", { x: 1, y: 2 }, 1)?.featureId).toBe(
    "z",
  );
  expect(hitSpatialFeature([edge], "g", { x: 1, y: 2 }, 1)).toBeUndefined();
});
it("rejects invalid rings on both plan and standalone document paths", () => {
  for (const points of [
    [],
    path.slice(0, 2),
    [path[0], path[2], path[1], path[5]],
    [...path, path[0]],
    [...path, { x: NaN, z: 2 }],
  ]) {
    expect(featurePolygon(points)).toBeUndefined();
    const features = [
      { ...zone(), outline: points.map((p) => ({ ...p, y: 0 })) },
    ];
    expect(() => toVenueDocument({ ...plan(), features })).toThrow();
    expect(
      validateVenueDocument({ ...toVenueDocument(plan()), features }),
    ).toContain("空间要素");
  }
});
it("drags only a picked vertex, rolls back a crossing, and honors locks", () => {
  const ed = createEditor(plan());
  ed.setFeature("z", { ...zone(), ...featurePolygon(path)! });
  const tool = createFeatureTool(ed, { mode: "vertex", id: "z" });
  const read = () => ed.plan.value.features![0];
  const before = read();
  expect(tool.handles()).toEqual(before.outline);
  tool.start({ x: 0, z: 0 });
  tool.move({ x: -1, z: 0 });
  expect(read().width).toBe(5);
  tool.end({ x: 5, z: 2 });
  expect(read()).toEqual(before);
  tool.start({ x: 2, z: 2 });
  tool.end({ x: 10, z: 10 });
  expect(read()).toEqual(before);
  tool.start(path[0]);
  tool.end({ x: -1, z: 0 });
  expect(read().outline![0].x).toBe(-1);
  expect(read().outline!.slice(1)).toEqual(before.outline!.slice(1));
  ed.undo();
  expect(read()).toEqual(before);
  ed.redo();
  expect(read().position.x).toBe(1.5);
  ed.setFeature("z", { ...read(), locked: true });
  expect(tool.handles()).toBeUndefined();
  tool.start({ x: -1, z: 0 });
  tool.end({ x: -5, z: 0 });
  expect(read().width).toBe(5);
  ed.destroy();
});
it("moves and resizes rotated outlines without shifting the opposite corner", () => {
  const ed = createEditor(plan());
  ed.setFeature("z", { ...zone(), ...featurePolygon(path, 2, 90)! });
  const read = () => ed.plan.value.features![0];
  const move = createFeatureTool(ed, { mode: "move", id: "z" });
  move.start(path[0]);
  move.end({ x: 1, z: 1 });
  expect(read().outline![0]).toEqual({ x: 1, y: 2, z: 1 });
  const resize = createFeatureTool(ed, { mode: "resize", id: "z" });
  resize.start({ x: 5, z: 4 });
  resize.end({ x: 9, z: 7 });
  expect(read().width).toBeCloseTo(6);
  expect(read().depth).toBeCloseTo(8);
  expect(read().outline![0].x).toBeCloseTo(1);
  expect(read().outline![0].z).toBeCloseTo(1);
  expect(read().outline![1].x).toBeCloseTo(9);
  ed.undo();
  expect(read().outline![1].x).toBe(5);
  ed.destroy();
});

it("retains concave outlines for routing obstacles and corridors", () => {
  const feature = { ...zone(), ...featurePolygon(path)! };
  const doc = toVenueDocument({
    ...plan(),
    features: [
      { ...feature, role: "obstacle" },
      { ...feature, id: "c", role: "corridor" },
    ],
  });
  const layout = extractRoutingLayout(doc, "f");
  expect(layout.obstacles.some((s) => s.polygon.length === 6)).toBe(true);
  expect(layout.corridors[0].polygon).toEqual(feature.outline);
});

it("round-trips sparse legacy rectangles beside transparent locked polygons", () => {
  const legacy = zone();
  const polygon = {
    ...zone(),
    ...featurePolygon(path, 3, 30)!,
    floorId: "g",
    id: "poly",
    locked: true,
    showLabel: false,
    style: { fillAlpha: 0, dashed: false, strokeWidth: 0 },
  };
  const input = { ...plan(), features: [legacy, polygon] };
  const { plan: restored, document } = readPlan(JSON.stringify(input));
  expect(restored.features).toEqual(input.features);
  expect(document.features).toEqual(input.features);
  expect(document.features![0]).not.toHaveProperty("outline");
  expect(document.seats.map((x) => x.id)).toEqual(
    toVenueDocument(input).seats.map((x) => x.id),
  );
  for (const key of ["locked", "edgeOnly", "wallBound", "showLabel"]) {
    const features = [{ ...polygon, [key]: "false" }];
    expect(() => readPlan(JSON.stringify({ ...input, features }))).toThrow();
    expect(validateVenueDocument({ ...document, features })).toContain(
      "空间要素",
    );
  }
});
it("reports feature validation paths without changing string validators", () => {
  for (const [reason, coords] of [
    [
      "outline.length",
      [
        [0, 0],
        [1, 1],
      ],
    ],
    [
      "outline.point",
      [
        [0, 0],
        [1, 1],
        [2, NaN],
      ],
    ],
    [
      "outline.geometry",
      [
        [0, 0],
        [1, 1],
        [2, 2],
      ],
    ],
    [
      "outline.geometry",
      [
        [0, 0],
        [2, 2],
        [0, 2],
        [2, 0],
      ],
    ],
  ] as const) {
    const features = [
      { ...zone(), outline: coords.map(([x, z]) => ({ x, y: 0, z })) },
    ];
    expect(() => toVenueDocument({ ...plan(), features })).toThrowError(
      expect.objectContaining({
        code: "INVALID_DOCUMENT",
        context: { path: "features[0]", featureId: "z", reason },
      }),
    );
    expect(
      validateVenueDocument({ ...toVenueDocument(plan()), features }),
    ).toEqual(expect.any(String));
  }
});
it("cancels invalid XZ gestures", () => {
  const ed = createEditor({ ...plan(), features: [zone()] });
  const tool = createFeatureTool(ed, { mode: "move", id: "z" });
  const bad = { x: 0, z: NaN };
  for (const method of ["start", "move", "end"] as const) {
    tool.start({ x: 0, z: 0 });
    tool.move({ x: 1, z: 2 });
    expect(() => tool[method](bad)).toThrowError(
      expect.objectContaining({
        code: "INVALID_ARGUMENT",
        context: { featureId: "z", reason: "point.xz" },
      }),
    );
    expect(ed.plan.value.features).toEqual([zone()]);
  }
});

it("does not lend live feature vertices or retain pointer inputs", () => {
  const p = plan();
  const outline = [
    { x: -2, y: 0, z: -1 },
    { x: 2, y: 0, z: -1 },
    { x: 2, y: 0, z: 1 },
    { x: -2, y: 0, z: 1 },
  ];
  p.features = [{ ...zone(), outline }];
  const ed = createEditor(p);
  const vertex = createFeatureTool(ed, { mode: "vertex", id: "z" });
  const handles = vertex.handles()!;
  handles[0].x = 30;
  expect(ed.exportPlan()).toEqual(p);
  const tool = createFeatureTool(ed, { mode: "move", id: "z" });
  const point = { x: 1, z: 1 };
  tool.start(point);
  point.x = 5;
  tool.end(point);
  expect(ed.plan.value.features![0].position.x).toBe(4);
  ed.undo();
  expect(ed.exportPlan()).toEqual(p);
});

it("snapshots handle settings and supports physical or screen radii and minimum resize", () => {
  const ed = createEditor(plan());
  ed.setFeature("z", zone());
  const settings = { mode: "resize" as const, id: "z", minSizeMeters: 1 };
  const tool = createFeatureTool(ed, settings);
  settings.minSizeMeters = 5;
  tool.start({ x: 2, z: 1 });
  tool.end({ x: -3, z: -2 });
  expect(ed.plan.value.features![0]).toMatchObject({ width: 1, depth: 1 });
  ed.setFeature("z", { ...zone(), ...featurePolygon(path)! });
  for (const [pixels, meters, hit] of [
    [1, undefined, false],
    [5, undefined, true],
    [5, 0, false],
  ] as const) {
    const v = createFeatureTool(ed, {
      mode: "vertex",
      id: "z",
      radiusPixels: pixels,
      radiusMeters: meters,
    });
    const before = ed.editBase;
    v.start({ x: 0.2, z: 0, metersPerPixel: 0.1 });
    v.end({ x: -1, z: 0 });
    expect(before !== ed.editBase).toBe(hit);
    if (hit) ed.undo();
  }
  expect(() =>
    createFeatureTool(ed, { mode: "resize", id: "z", minSizeMeters: 0 }),
  ).toThrow();
});
