import { describe, expect, it, vi } from "vitest";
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
  it.each(["edit", "preview", "snapshot"])(
    "keeps a warm seat cache and dirty IDs consistent on mixed %s commit",
    (mode) => {
      const ed = createEditor(makePlan());
      const [a, b] = ed.area.value.blocks;
      expect(ed.shapes.value[1].list).toHaveLength(12);
      const mutate = () => {
        a.x++;
        b.overrides["0-0"] = { removed: true };
      };
      if (mode === "preview") {
        const tx = ed.beginTransaction();
        tx.preview(mutate);
        tx.commit();
      } else if (mode === "snapshot") {
        const before = ed.snapshot();
        mutate();
        ed.commit(before);
      } else ed.edit(mutate);
      expect(ed.lastChange?.blockIds).toEqual([a.id, b.id]);
      expect(ed.shapes.value[1].list).toHaveLength(11);
      ed.edit(() => {
        delete b.overrides["0-0"].removed;
      });
      expect(ed.shapes.value[1].list).toHaveLength(12);
      ed.undo();
      expect(ed.shapes.value[1].list).toHaveLength(11);
      ed.redo();
      expect(ed.shapes.value[1].list).toHaveLength(12);
    },
  );

  it.each(["edit", "preview"])(
    "rolls back a throwing %s callback and keeps history usable",
    (mode) => {
      const ed = createEditor(makePlan());
      const before = ed.snapshot();
      const tx = mode === "preview" ? ed.beginTransaction("drag") : undefined;
      const fail = () => {
        ed.area.value.blocks[0].x++;
        ed.area.value.blocks[1].overrides["0-0"] = { removed: true };
        throw new Error("invalid input");
      };
      expect(() => (tx ? tx.preview(fail) : ed.edit(fail))).toThrow(
        "invalid input",
      );
      expect(ed.snapshot()).toBe(before);
      expect(ed.past.value).toHaveLength(0);
      expect(ed.lastChange?.source).toBe("cancel");
      if (tx) expect(tx.active).toBe(false);
      ed.edit(() => {
        ed.area.value.blocks[0].x++;
      });
      expect(ed.past.value).toHaveLength(1);
    },
  );

  it("emits classified EditorChangeSet on commit, undo, redo, and open", () => {
    const ed = createEditor(makePlan());
    const events: (EditorChangeSet | undefined)[] = [];
    ed.on("change", (c) => events.push(c));

    const b0 = ed.area.value.blocks[0];
    const b1 = ed.area.value.blocks[1];

    // 1. Pose edit
    ed.select([b0.id]);
    ed.nudge(10, 5);
    expect(ed.lastChange).toMatchObject({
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
    expect(ed.lastChange).toMatchObject({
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
    expect(committed).toMatchObject({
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
    expect(ed.lastChange).toMatchObject({
      kind: "style",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
    });

    const tx = ed.beginTransaction("in-place-preview");
    tx.preview(() => {
      ed.area.value.blocks[0].overrides["0-0"].removed = true;
    });
    expect(ed.lastChange).toMatchObject({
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

  it("supports snapshot()+commit(before) used by interactive drags and classifies changes accurately", () => {
    const ed = createEditor(makePlan());
    const b0 = ed.area.value.blocks[0];
    const before = ed.snapshot();
    b0.x += 20;
    const change = ed.commit(before, "interactive-drag");
    expect(change).toMatchObject({
      kind: "pose",
      source: "commit",
      areaIds: ["a1"],
      blockIds: [b0.id],
      label: "interactive-drag",
    });

    // Also catches in-place nested override mutation via snapshot()+commit()
    b0.overrides["0-0"] = { band: "std" };
    const beforeNested = ed.snapshot();
    b0.overrides["0-0"].band = "vip";
    const nestedChange = ed.commit(beforeNested);
    expect(nestedChange).toMatchObject({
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

it("validates command batches atomically and versions mixed changes through history", () => {
  const ed = createEditor(makePlan());
  const [a, b] = ed.area.value.blocks;
  const before = ed.snapshot();
  expect(() =>
    ed.execute([
      { op: "pose", blockId: a.id, value: { x: 12 } },
      { op: "rows", blockId: b.id, value: { rows: 0 } },
    ]),
  ).toThrow();
  expect(ed.snapshot()).toBe(before);
  expect(ed.geometryRevision).toBe(0);
  expect(ed.past.value).toHaveLength(0);
  const change = ed.execute([
    { op: "pose", blockId: a.id, value: { x: 12 } },
    { op: "overrides", blockId: a.id, changes: { "0-0": { band: "vip" } } },
  ]);
  expect(change).toMatchObject({
    documentId: "tx-plan",
    baseRevision: 0,
    revision: 1,
    domains: expect.arrayContaining(["pose", "style"]),
    full: false,
  });
  expect(change?.seatIds).toHaveLength(1);
  expect(() =>
    ed.execute([{ op: "rows", blockId: a.id, value: { cols: 5 } }], 0),
  ).toThrow();
  ed.undo();
  expect(ed.geometryRevision).toBe(2);
  expect(ed.snapshot()).toBe(before);
  ed.redo();
  expect(ed.geometryRevision).toBe(3);
  expect(ed.area.value.blocks[0].x).toBe(12);
});
it("invalidates nested edits on each preview, including return to origin", () => {
  const ed = createEditor(makePlan());
  const [a, b] = ed.area.value.blocks;
  const tx = ed.beginTransaction();
  tx.preview(() => {
    a.x++;
    b.overrides["0-0"] = { removed: true };
  });
  expect(ed.shapes.value[1].list.length).toBe(11);
  tx.preview(() => {
    a.x--;
    delete b.overrides["0-0"];
  });
  expect(ed.shapes.value[1].list.length).toBe(12);
  expect(ed.lastChange?.blockIds).toContain(b.id);
  expect(tx.commit()).toBeUndefined();
  expect(ed.geometryRevision).toBe(0);
  expect(() => ed.edit(() => ed.edit(() => {}))).toThrow();
  expect(ed.past.value).toHaveLength(0);
});

it("isolates a failing listener and its failing diagnostic callback", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const error = Error("listener"),
      reportError = Error("reporter");
    const ed = createEditor(makePlan(), {
      onListenerError() {
        throw reportError;
      },
    });
    const next = vi.fn();
    ed.on("selectionChange", () => {
      throw error;
    });
    ed.on("selectionChange", next);
    ed.select([]);
    expect(next).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith("[venue-core] selectionChange", {
      error,
      reportError,
    });
    ed.destroy();
  } finally {
    log.mockRestore();
  }
});

it("defers resubscribed listeners until the next editor event", () => {
  const ed = createEditor(makePlan());
  const listener = vi.fn(() => {
    off();
    if (listener.mock.calls.length < 3)
      off = ed.on("selectionChange", listener);
  });
  let off = ed.on("selectionChange", listener);
  ed.select([]);
  expect(listener).toHaveBeenCalledOnce();
  ed.select([]);
  expect(listener).toHaveBeenCalledTimes(2);
  ed.destroy();
});

it("owns inserted blocks, selection inputs and history stacks", () => {
  const ed = createEditor(makePlan());
  const b = ed.make("stage", { x: 1, y: 2 });
  ed.add(b);
  const ids = [b.id];
  ed.select(ids);
  ids.pop();
  b.name = "leaked";
  expect(ed.ids.value).toEqual([b.id]);
  expect(ed.current.value?.name).not.toBe("leaked");
  expect(Object.isFrozen(ed.past.value)).toBe(true);
  ed.undo();
  expect(Object.isFrozen(ed.future.value)).toBe(true);
  ed.redo();
  expect(ed.area.value.blocks.at(-1)?.name).not.toBe("leaked");
});

it("limits creation defaults to sizing and keeps identity and existing data", () => {
  const plan = makePlan();
  const rows = { rows: 2, cols: 4 };
  const ed = createEditor(plan, {
    blockDefaults: {
      rows,
      stage: { w: 180, h: 32, ...{ id: "forged" } },
    },
  });
  rows.cols = 40;
  expect(ed.make("rows", { x: 0, y: 0 })).toMatchObject({ rows: 2, cols: 4 });
  const stage = ed.make("stage", { x: 1, y: 2 });
  expect(stage).toMatchObject({ x: 1, y: 2, w: 180, h: 32 });
  expect(stage.id).not.toBe("forged");
  expect(ed.exportPlan()).toEqual(plan);
  expect(() =>
    createEditor(plan, { blockDefaults: { rows: { rows: 1e8 } } }).make(
      "rows",
      { x: 0, y: 0 },
    ),
  ).toThrow();
  expect(() =>
    createEditor(plan, { blockDefaults: { text: { h: 0 } } }).make("text", {
      x: 0,
      y: 0,
    }),
  ).toThrow();
});

it("rejects duplicate block identity before placement or editor events", () => {
  const ed = createEditor(makePlan());
  const before = ed.exportPlan();
  const selection = vi.fn();
  ed.on("selectionChange", selection);
  expect(() => ed.add(before.areas[0].blocks[0])).toThrow();
  expect(ed.exportPlan()).toEqual(before);
  expect(selection).not.toHaveBeenCalled();
  expect(ed.past.value).toHaveLength(0);
});

it("keeps selection and derived membership consistent when consumers try to write", () => {
  const ed = createEditor(makePlan());
  const [a, b] = ed.area.value.blocks;
  ed.select([a.id]);
  expect(() => Reflect.set(ed.ids.value, 0, b.id)).not.toThrow();
  expect(ed.ids.value[0]).toBe(a.id);
  expect(() => (ed.chosen.value as Set<string>).clear()).toThrow();
  expect(ed.current.value).toBe(a);
  ed.select([b.id]);
  expect(ed.current.value).toBe(b);
});

it("owns nested seat patches, preserving explicit clears and one history entry per transaction", () => {
  const ed = createEditor(makePlan());
  ed.choose("seat");
  ed.select([ed.shapes.value[0].list[0].id, ed.shapes.value[0].list[1].id]);
  const offset = { x: 2, y: 3 },
    fit = { x: 4, y: 5, angle: 6 };
  ed.edit(() => ed.patchSeats({ offset, fit, tags: ["one"] }));
  const row = ed.area.value.blocks[0];
  const first = row.overrides["0-0"];
  offset.x = 99;
  fit.angle = 90;
  expect(first.offset!.x).toBe(2);
  expect(first.fit!.angle).toBe(6);
  expect(first.fit).not.toBe(row.overrides["0-1"].fit);
  expect(ed.past.value.length).toBe(1);
  ed.patchSeats({ offset: undefined });
  expect(first).not.toBe(row.overrides["0-0"]);
  expect(row.overrides["0-0"].offset).toBeUndefined();
  expect(ed.past.value.length).toBe(2);
  ed.undo();
  expect(ed.area.value.blocks[0].overrides["0-0"].offset?.x).toBe(2);
});

it("supports preview, rollback and legacy snapshot seat writes without double commits", () => {
  const ed = createEditor(makePlan());
  ed.choose("seat");
  ed.select([ed.shapes.value[0].list[0].id]);
  const tx = ed.beginTransaction();
  tx.preview(() => ed.patchSeats({ offset: { x: 1, y: 2 } }));
  tx.cancel();
  expect(ed.past.value).toHaveLength(0);
  const original = ed.snapshot();
  ed.patchSeats({ disabled: true });
  ed.commit(original);
  expect(ed.past.value).toHaveLength(1);
  expect(() =>
    ed.patchSeats({ fit: { x: 0, y: 0, angle: Infinity } }),
  ).toThrow();
  expect(ed.past.value).toHaveLength(1);
  expect(ed.area.value.blocks[0].overrides["0-0"]).toEqual({ disabled: true });
});

it("validates the same override fields before import, edit and command serialization", () => {
  for (const invalid of [
    { note: 7 },
    { rowLabel: false },
    { removed: 1 },
    { fit: { x: 0, y: 1, angle: 0, aisleBefore: "yes" } },
    { offset: null },
  ]) {
    const p = makePlan();
    const ed = createEditor(p);
    const b = p.areas[0].blocks[0];
    const change = invalid as unknown as (typeof b.overrides)[string];
    b.overrides["0-0"] = change;
    expect(() => createEditor(p)).toThrow();
    ed.choose("seat");
    ed.select([ed.shapes.value[0].list[0].id]);
    const before = ed.exportPlan();
    expect(() => ed.patchSeats(change)).toThrow();
    expect(() =>
      ed.execute(
        [{ op: "overrides", blockId: b.id, changes: { "0-0": change } }],
        ed.editBase,
      ),
    ).toThrow();
    expect(ed.exportPlan()).toEqual(before);
    expect(ed.past.value).toHaveLength(0);
  }
});
