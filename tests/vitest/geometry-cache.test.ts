import { describe, expect, it } from "vitest";
import { block, type Plan } from "@itagan/venue-model";
import { createEditor } from "../../packages/venue-core/src";
import { createGeometryCache } from "../../packages/venue-core/src/editor-geometry-cache";

function makeLargePlan(blocksCount: number, rows: number, cols: number): Plan {
  const blocks = [];
  for (let i = 0; i < blocksCount; i++) {
    const b = block(
      "rows",
      "S" + i,
      (i % 5) * 400,
      Math.floor(i / 5) * 300,
      "b1",
      { rows, cols },
    );
    b.seatIds = {};
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        b.seatIds[`${r}-${c}`] = `${b.id}:${r}-${c}`;
        if ((r + c) % 4 === 0) b.overrides[`${r}-${c}`] = { band: "b2" };
      }
    }
    blocks.push(b);
  }
  return {
    id: "cache-plan",
    name: "Cache Hall",
    version: 1,
    metersPerUnit: 0.05,
    bands: [
      { id: "b1", name: "Std", color: "#3b82f6" },
      { id: "b2", name: "VIP", color: "#f59e0b" },
    ],
    areas: [{ id: "a1", name: "Main", elevation: 0, blocks }],
  };
}

describe("createGeometryCache & structural sharing on undo/redo (T2)", () => {
  it("returns cached shape identity on pose/rotation changes and recomputes on layout/style changes", () => {
    const shapeFor = createGeometryCache();
    const b = block("rows", "R1", 0, 0, "b1", { rows: 3, cols: 4 });
    const s1 = shapeFor(b);

    // Pose changes do not invalidate local geometry cache
    b.x += 50;
    b.y -= 20;
    b.rotation = 30;
    expect(shapeFor(b)).toBe(s1);

    // Layout change invalidates cache
    b.rows = 4;
    const s2 = shapeFor(b);
    expect(s2).not.toBe(s1);
    expect(s2.list).toHaveLength(16);

    // Override replacement invalidates cache
    b.overrides = { ...b.overrides, "0-0": { band: "b2" } };
    const s3 = shapeFor(b);
    expect(s3).not.toBe(s2);

    // In-place ellipse sub-field mutation invalidates cache
    b.layout = "ellipse";
    b.ellipse = { a: 100, b: 60, start: -1, end: 1 };
    const s4 = shapeFor(b);
    b.ellipse.a = 120;
    const s5 = shapeFor(b);
    expect(s5).not.toBe(s4);
  });

  it("preserves untouched block object references and cached shapes across undo/redo and cancel", () => {
    const ed = createEditor(makeLargePlan(6, 5, 6));
    const initialShapes = ed.shapes.value;
    const untouchedBlocks = ed.area.value.blocks.slice(1);
    const untouchedShapes = initialShapes.slice(1);

    // Move only block 0
    ed.select([ed.area.value.blocks[0].id]);
    ed.nudge(25, 10);
    ed.undo();

    const afterUndoBlocks = ed.area.value.blocks.slice(1);
    const afterUndoShapes = ed.shapes.value.slice(1);
    for (let i = 0; i < untouchedBlocks.length; i++) {
      expect(afterUndoBlocks[i]).toBe(untouchedBlocks[i]);
      expect(afterUndoShapes[i]).toBe(untouchedShapes[i]);
    }

    ed.redo();
    const afterRedoBlocks = ed.area.value.blocks.slice(1);
    const afterRedoShapes = ed.shapes.value.slice(1);
    for (let i = 0; i < untouchedBlocks.length; i++) {
      expect(afterRedoBlocks[i]).toBe(untouchedBlocks[i]);
      expect(afterRedoShapes[i]).toBe(untouchedShapes[i]);
    }

    // Transaction cancel also preserves untouched block references
    const tx = ed.beginTransaction("cancel-preserve");
    tx.preview(() => {
      ed.area.value.blocks[0].x += 100;
    });
    tx.cancel();
    for (let i = 0; i < untouchedBlocks.length; i++) {
      expect(ed.area.value.blocks[i + 1]).toBe(untouchedBlocks[i]);
      expect(ed.shapes.value[i + 1]).toBe(untouchedShapes[i]);
    }
  });

  it("invalidates cache when rowOffsets or rowWidths are mutated in-place", () => {
    const shapeFor = createGeometryCache();
    const b = block("rows", "R2", 0, 0, "b1", { rows: 2, cols: 3 });
    b.rowOffsets = [0, 0];
    b.rowWidths = [3, 3];
    const s1 = shapeFor(b);
    expect(shapeFor(b)).toBe(s1);

    b.rowOffsets[1] = 2;
    const s2 = shapeFor(b);
    expect(s2).not.toBe(s1);
    expect(shapeFor(b)).toBe(s2);

    b.rowWidths[0] = 4;
    const s3 = shapeFor(b);
    expect(s3).not.toBe(s2);
  });
});
