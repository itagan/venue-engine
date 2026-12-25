import { describe, expect, it } from "vitest";
import { block, type Plan } from "@itagan/venue-model";
import {
  createEditor,
  diffPlanChanges,
  type EditorChangeSet,
} from "../../packages/venue-core/src";
import { isVenueError } from "@itagan/venue-geometry";

function makePlan(): Plan {
  return {
    id: "tx-plan",
    name: "Transaction Hall",
    version: 1,
    metersPerUnit: 0.05,
    bands: [
      { id: "std", name: "Standard", color: "#3b82f6" },
      { id: "vip", name: "VIP", color: "#f59e0b" },
    ],
    areas: [
      {
        id: "a1",
        name: "Floor 1",
        elevation: 0,
        blocks: [
          block("rows", "Sec A", 0, 0, "std", { rows: 3, cols: 4 }),
          block("rows", "Sec B", 200, 0, "std", { rows: 3, cols: 4 }),
        ],
      },
    ],
  };
}

describe("createEditor transactions & EditorChangeSet (T1)", () => {
  it("emits classified EditorChangeSet on commit, undo, redo, and open", () => {
    const ed = createEditor(makePlan());
    const events: (EditorChangeSet | undefined)[] = [];
    ed.on("change", (c) => events.push(c));

    const b0 = ed.area.value.blocks[0];
    const b1 = ed.area.value.blocks[1];

    // 1. Pose edit
    ed.select([b0.id]);
    ed.nudge(10, 5);
    expect(ed.lastChange).toEqual({
      kind: "pose",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
    });
    expect(Object.isFrozen(ed.lastChange)).toBe(true);
    expect(events.at(-1)).toEqual(ed.lastChange);

    // 2. Style edit (band paint)
    ed.band.value = "vip";
    const seat0 = ed.shapes.value[0].list[0].id;
    ed.paint(new Set([seat0]));
    expect(ed.lastChange).toEqual({
      kind: "style",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
    });

    // 3. Geometry edit (rows change)
    ed.edit(() => {
      ed.area.value.blocks[1].rows = 4;
    });
    expect(ed.lastChange?.kind).toBe("geometry");
    expect(ed.lastChange?.blockIds).toEqual([b1.id]);

    // 4. Undo & redo emit structured changes
    ed.undo();
    expect(ed.lastChange?.source).toBe("undo");
    expect(ed.lastChange?.kind).toBe("geometry");
    expect(ed.lastChange?.blockIds).toEqual([b1.id]);

    ed.redo();
    expect(ed.lastChange?.source).toBe("redo");
    expect(ed.lastChange?.kind).toBe("geometry");
    expect(ed.lastChange?.blockIds).toEqual([b1.id]);

    // 5. Open emits reset
    ed.open(makePlan());
    expect(ed.lastChange?.kind).toBe("reset");
    expect(ed.lastChange?.source).toBe("open");
  });

  it("supports beginTransaction preview, single-step commit, and lossless cancel", () => {
    const ed = createEditor(makePlan());
    const b0 = ed.area.value.blocks[0];
    const initialX = b0.x;
    const sources: string[] = [];
    ed.on("change", (c) => {
      if (c) sources.push(c.source);
    });

    // Multi-step preview followed by single commit collapses into 1 history entry
    const tx = ed.beginTransaction("drag-block");
    expect(tx.active).toBe(true);
    expect(tx.label).toBe("drag-block");

    tx.preview(() => {
      ed.area.value.blocks[0].x = initialX + 5;
    });
    tx.preview(() => {
      ed.area.value.blocks[0].x = initialX + 15;
    });
    expect(ed.past.value).toHaveLength(0);
    expect(sources).toEqual(["preview", "preview"]);

    const committed = tx.commit();
    expect(tx.active).toBe(false);
    expect(committed).toEqual({
      kind: "pose",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
      label: "drag-block",
    });
    expect(ed.past.value).toHaveLength(1);
    expect(ed.area.value.blocks[0].x).toBe(initialX + 15);

    // No-op transaction returns undefined and does not push history
    const noopTx = ed.beginTransaction("noop");
    expect(noopTx.commit()).toBeUndefined();
    expect(ed.past.value).toHaveLength(1);

    // Cancelled transaction restores original state without polluting history
    const cancelTx = ed.beginTransaction("cancel-me");
    cancelTx.preview(() => {
      ed.area.value.blocks[0].x = initialX + 999;
    });
    expect(ed.area.value.blocks[0].x).toBe(initialX + 999);
    cancelTx.cancel();
    expect(cancelTx.active).toBe(false);
    expect(ed.area.value.blocks[0].x).toBe(initialX + 15);
    expect(ed.past.value).toHaveLength(1);
    // Idempotent second cancel does not throw
    cancelTx.cancel();
  });

  it("rejects overlapping transactions and post-close preview/commit with VenueError", () => {
    const ed = createEditor(makePlan());
    const tx = ed.beginTransaction("first");

    try {
      ed.beginTransaction("second");
      expect.unreachable("should throw CONFLICT");
    } catch (err) {
      expect(isVenueError(err, "CONFLICT")).toBe(true);
    }

    tx.commit();

    try {
      tx.preview(() => {});
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
    }

    try {
      tx.commit();
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
    }
  });

  it("classifies structure and area changes accurately via diffPlanChanges", () => {
    const p1 = makePlan();
    const p2 = JSON.parse(JSON.stringify(p1)) as Plan;
    p2.areas[0].blocks.push(block("stage", "Main Stage", 0, -100, "std"));
    const structChange = diffPlanChanges(p1, p2, "commit");
    expect(structChange.kind).toBe("structure");
    expect(structChange.blockIds).toEqual([p2.areas[0].blocks[2].id]);

    const p3 = JSON.parse(JSON.stringify(p1)) as Plan;
    p3.areas.push({ id: "a2", name: "Balcony", elevation: 4, blocks: [] });
    const areaChange = diffPlanChanges(p1, p3, "commit");
    expect(areaChange.kind).toBe("area");
    expect(areaChange.areaIds).toEqual(["a2"]);
  });

  it("detects in-place nested override mutations in both edit() and transaction.preview()", () => {
    const ed = createEditor(makePlan());
    const b0 = ed.area.value.blocks[0];
    b0.overrides["0-0"] = { band: "std" };

    ed.edit(() => {
      ed.area.value.blocks[0].overrides["0-0"].band = "vip";
    });
    expect(ed.lastChange).toEqual({
      kind: "style",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
    });

    const tx = ed.beginTransaction("in-place-preview");
    tx.preview(() => {
      ed.area.value.blocks[0].overrides["0-0"].removed = true;
    });
    expect(ed.lastChange).toEqual({
      kind: "geometry",
      source: "preview",
      areaIds: ["a1"],
      blockIds: [b0.id],
      label: "in-place-preview",
    });
    tx.cancel();
    expect(ed.area.value.blocks[0].overrides["0-0"].removed).toBeUndefined();
  });

  it("blocks concurrent edit/commit/undo/redo during an active transaction and invalidates on open()", () => {
    const ed = createEditor(makePlan());
    ed.select([ed.area.value.blocks[0].id]);
    ed.nudge(5, 0); // populate past stack

    const tx = ed.beginTransaction("exclusive");
    tx.preview(() => {
      ed.area.value.blocks[0].x += 10;
    });

    for (const op of [
      () => ed.edit(() => {}),
      () => ed.nudge(1, 0),
      () => ed.commit(ed.snapshot()),
      () => ed.undo(),
      () => ed.redo(),
    ]) {
      try {
        op();
        expect.unreachable("should throw CONFLICT");
      } catch (err) {
        expect(isVenueError(err, "CONFLICT")).toBe(true);
      }
    }

    // open() immediately invalidates the active transaction
    const nextPlan = makePlan();
    nextPlan.id = "fresh-plan";
    ed.open(nextPlan);
    expect(tx.active).toBe(false);

    // cancel() on an invalidated transaction is a safe no-op and does not overwrite the new plan
    tx.cancel();
    expect(ed.plan.value.id).toBe("fresh-plan");

    // commit() on an invalidated transaction throws INVALID_ARGUMENT
    try {
      tx.commit();
      expect.unreachable("should throw INVALID_ARGUMENT");
    } catch (err) {
      expect(isVenueError(err, "INVALID_ARGUMENT")).toBe(true);
    }
  });

  it("fast-paths snapshot()+commit(before) used by interactive drags and classifies changes accurately", () => {
    const ed = createEditor(makePlan());
    const b0 = ed.area.value.blocks[0];
    const before = ed.snapshot();
    b0.x += 20;
    const change = ed.commit(before, "interactive-drag");
    expect(change).toEqual({
      kind: "pose",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
      label: "interactive-drag",
    });

    // Fallback still catches in-place nested override mutation via snapshot()+commit()
    b0.overrides["0-0"] = { band: "std" };
    const beforeNested = ed.snapshot();
    b0.overrides["0-0"].band = "vip";
    const nestedChange = ed.commit(beforeNested);
    expect(nestedChange).toEqual({
      kind: "style",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
    });
  });

  it("preserves valid block selection across undo() and redo() on the same area", () => {
    const ed = createEditor(makePlan());
    const b0 = ed.area.value.blocks[0];
    ed.select([b0.id]);
    ed.edit(() => {
      ed.area.value.blocks[0].band = "vip";
    });
    expect(ed.ids.value).toEqual([b0.id]);

    ed.undo();
    expect(ed.area.value.blocks[0].band).toBe("std");
    expect(ed.ids.value).toEqual([b0.id]);

    ed.redo();
    expect(ed.area.value.blocks[0].band).toBe("vip");
    expect(ed.ids.value).toEqual([b0.id]);
  });
});
