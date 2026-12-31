import { expect, it } from "vitest";
import {
  block,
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
} from "../../packages/venue-engine/src/core";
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
