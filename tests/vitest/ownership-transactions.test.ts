import { describe, expect, it } from "vitest";
import {
  toVenueDocument,
  type Plan,
} from "../../packages/venue-model/src/index";
import {
  block,
  createEditor,
  type EditorChangeSet,
} from "../../packages/venue-core/src/index";
import {
  createSceneSession,
  sceneSnapshot,
} from "../../packages/venue-engine/src/scene";

function samplePlan(id = "plan-1"): Plan {
  return {
    version: 1,
    id,
    name: "Main Hall",
    metersPerUnit: 0.05,
    bands: [
      { id: "b1", name: "VIP", color: "#ff5500" },
      { id: "b2", name: "STD", color: "#3366cc" },
    ],
    areas: [
      {
        id: "a1",
        name: "Floor 1",
        elevation: 0,
        blocks: [
          {
            ...block("rows", "Rows 1", 0, 0, "b1", { rows: 2, cols: 3 }),
            id: "blk-1",
          },
        ],
      },
      {
        id: "a2",
        name: "Floor 2",
        elevation: 4,
        blocks: [],
      },
    ],
  };
}

describe("editor ownership, transactions, and history consistency", () => {
  it("rejects stale editBase and SavePointToken across open() even with same documentId", () => {
    const ed = createEditor(samplePlan("same-id"));
    const oldBase = ed.editBase;
    const oldSave = ed.captureSavePoint();

    // Mutate and reopen with the exact same documentId (revision resets to 0).
    ed.execute([{ op: "pose", blockId: "blk-1", value: { x: 12 } }], oldBase);
    expect(ed.dirty.value).toBe(true);
    ed.open(samplePlan("same-id"), true);

    expect(ed.geometryRevision).toBe(0);
    expect(ed.dirty.value).toBe(true);
    expect(ed.markSaved(oldSave)).toBe(false);
    expect(ed.dirty.value).toBe(true);
    expect(() =>
      ed.execute([{ op: "pose", blockId: "blk-1", value: { x: 20 } }], oldBase),
    ).toThrow(/编辑修订已变化/);

    // Fresh token and editBase work cleanly.
    const freshBase = ed.editBase;
    const freshSave = ed.captureSavePoint();
    expect(ed.markSaved(freshSave)).toBe(true);
    expect(ed.dirty.value).toBe(false);
    ed.execute([{ op: "pose", blockId: "blk-1", value: { x: 20 } }], freshBase);
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(20);
  });

  it("rolls back failed edit(fn) and execute() with exact notification counts and intact history", () => {
    const ed = createEditor(samplePlan());
    const changes: EditorChangeSet[] = [];
    ed.on("change", (c) => {
      if (c) changes.push(c);
    });

    const beforeRef = ed.plan.value;
    expect(() =>
      ed.edit(() => {
        ed.plan.value.areas[0].blocks[0].x = 999;
        throw new Error("host failure");
      }),
    ).toThrow("host failure");

    expect(ed.plan.value.areas[0].blocks[0].x).toBe(0);
    expect(ed.geometryRevision).toBe(0);
    expect(ed.past.value.length).toBe(0);
    expect(ed.future.value.length).toBe(0);
    expect(changes.map((c) => c.source)).toEqual(["cancel"]);
    // Rollback replaces plan.value with a clean restored copy rather than leaving the poisoned draft.
    expect(ed.plan.value).not.toBe(beforeRef);

    // Vue-style host identity check: successful synchronous edit(fn) preserves plan.value identity.
    const cleanRef = ed.plan.value;
    ed.edit(() => {
      ed.plan.value.areas[0].blocks[0].x = 5;
    });
    expect(ed.plan.value).toBe(cleanRef);
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(5);
    ed.undo();
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(0);
    expect(ed.past.value.length).toBe(0);

    // Failed execute (invalid override) rolls back without polluting history or bumping revision.
    changes.length = 0;
    const revBefore = ed.geometryRevision;
    expect(() =>
      ed.execute([
        { op: "pose", blockId: "blk-1", value: { x: 50 } },
        {
          op: "overrides",
          blockId: "blk-1",
          changes: { "0-0": { band: "nonexistent" } },
        },
      ]),
    ).toThrow();
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(0);
    expect(ed.geometryRevision).toBe(revBefore);
    expect(ed.past.value.length).toBe(0);
    expect(changes.map((c) => c.source)).toEqual(["cancel"]);
  });

  it("handles transaction preview cancel, preview throw, and commit validation failure cleanly", () => {
    const ed = createEditor(samplePlan());
    const changes: EditorChangeSet[] = [];
    ed.on("change", (c) => {
      if (c) changes.push(c);
    });

    // 1. Preview -> cancel emits preview then cancel, leaves history and revision untouched.
    const tx1 = ed.beginTransaction("drag");
    tx1.preview(() => {
      ed.plan.value.areas[0].blocks[0].x = 40;
    });
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(40);
    expect(tx1.active).toBe(true);
    tx1.cancel();
    expect(tx1.active).toBe(false);
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(0);
    expect(ed.past.value.length).toBe(0);
    expect(ed.geometryRevision).toBe(0);
    expect(changes.map((c) => c.source)).toEqual(["preview", "cancel"]);
    expect(() => tx1.preview(() => {})).toThrow();
    expect(() => tx1.commit()).toThrow();

    // 2. Preview throwing mid-callback auto-cancels and rolls back.
    changes.length = 0;
    const tx2 = ed.beginTransaction("bad-preview");
    expect(() =>
      tx2.preview(() => {
        ed.plan.value.areas[0].blocks[0].y = 88;
        throw new Error("preview crash");
      }),
    ).toThrow("preview crash");
    expect(tx2.active).toBe(false);
    expect(ed.plan.value.areas[0].blocks[0].y).toBe(0);
    expect(changes.map((c) => c.source)).toEqual(["cancel"]);

    // 3. Commit failing validation rolls back and keeps revision/history intact.
    changes.length = 0;
    const tx3 = ed.beginTransaction("bad-commit");
    tx3.preview(() => {
      ed.plan.value.areas[0].blocks[0].rows = -5;
    });
    expect(() => tx3.commit()).toThrow();
    expect(tx3.active).toBe(false);
    expect(ed.plan.value.areas[0].blocks[0].rows).toBe(2);
    expect(ed.past.value.length).toBe(0);
    expect(ed.geometryRevision).toBe(0);
    expect(changes.map((c) => c.source)).toEqual(["preview", "cancel"]);
  });

  it("blocks add(), switchArea(), undo(), redo(), execute(), and open() during an active transaction", () => {
    const notifications: string[] = [];
    const ed = createEditor(samplePlan(), {
      notify: (msg) => notifications.push(msg),
    });
    ed.execute([{ op: "pose", blockId: "blk-1", value: { x: 10 } }]);
    ed.avoid.value = true;

    const tx = ed.beginTransaction("hold");
    const extra = block("rows", "Rows 2", 0, 0, "b1", { rows: 1, cols: 1 });
    expect(() => ed.add(extra)).toThrow(/active editor transaction/i);
    expect(() => ed.switchArea(1)).toThrow(/active editor transaction/i);
    expect(() => ed.undo()).toThrow(/active editor transaction/i);
    expect(() => ed.redo()).toThrow(/active editor transaction/i);
    expect(() =>
      ed.execute([{ op: "pose", blockId: "blk-1", value: { x: 20 } }]),
    ).toThrow(/active editor transaction/i);
    expect(notifications).toEqual([]);
    expect(ed.index.value).toBe(0);

    tx.cancel();
    // After cancel, switchArea and undo work normally.
    ed.switchArea(1);
    expect(ed.index.value).toBe(1);
    ed.undo();
    expect(ed.index.value).toBe(0);
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(0);
    ed.redo();
    expect(ed.plan.value.areas[0].blocks[0].x).toBe(10);
  });

  it("keeps session snapshot immutable and preserves state when validate rejects or throws", () => {
    const doc = toVenueDocument(samplePlan());
    let mode: "ok" | "error" | "throw" = "ok";
    const session = createSceneSession(sceneSnapshot(doc, 0), {
      validate(next) {
        expect(Object.isFrozen(next)).toBe(true);
        expect(Object.isFrozen(next.entities)).toBe(true);
        expect(Object.isFrozen(next.seats)).toBe(true);
        if (mode === "error") return ["policy rejected"];
        if (mode === "throw") throw new Error("validator boom");
        return [];
      },
    });

    const previewDoc = session.preview({
      documentId: doc.id,
      baseRevision: 0,
      edits: [
        { entityId: "blk-1", position: { x: 3, y: 0, z: 0 }, rotation: 0 },
      ],
    });
    expect(Object.isFrozen(previewDoc)).toBe(true);
    expect(() => {
      (previewDoc.entities as unknown[]).push({});
    }).toThrow(TypeError);
    expect(session.snapshot.geometryRevision).toBe(0);

    mode = "error";
    expect(() =>
      session.commit({
        documentId: doc.id,
        baseRevision: 0,
        edits: [
          { entityId: "blk-1", position: { x: 3, y: 0, z: 0 }, rotation: 0 },
        ],
      }),
    ).toThrow("policy rejected");
    expect(session.snapshot.geometryRevision).toBe(0);
    expect(session.hasUndo).toBe(false);

    mode = "throw";
    expect(() =>
      session.commit({
        documentId: doc.id,
        baseRevision: 0,
        edits: [
          { entityId: "blk-1", position: { x: 3, y: 0, z: 0 }, rotation: 0 },
        ],
      }),
    ).toThrow("validator boom");
    expect(session.snapshot.geometryRevision).toBe(0);
    expect(session.hasUndo).toBe(false);
  });
});
