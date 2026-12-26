import { describe, expect, it } from "vitest";
import { createEditor } from "../../packages/venue-core/src/editor";
import { createVisualFeed } from "../../packages/venue-engine/src/session";
import { block, type Plan } from "@itagan/venue-model";

function makePlan(id = "plan-1", name = "Hall A"): Plan {
  return {
    id,
    name,
    version: 1,
    metersPerUnit: 0.025,
    bands: [{ id: "b1", name: "Standard", color: "#0f766e" }],
    areas: [
      {
        id: "a1",
        name: "Main",
        elevation: 0,
        blocks: [
          block("rows", "R1", 100, 100, "b1", {
            id: "blk-1",
            seatNamespace: "r1",
            layout: "linear",
            rows: 2,
            cols: 4,
            step: 36,
            gap: 28,
            w: 120,
            h: 80,
            color: "#0f766e",
            seatIds: {},
          }),
        ],
      },
    ],
  };
}

describe("editor save-point tokens", () => {
  it("tracks async saves accurately and restores clean on undo", () => {
    const ed = createEditor(makePlan());
    expect(ed.dirty.value).toBe(false);

    ed.edit(() => {
      ed.area.value.blocks[0].x = 120;
    });
    expect(ed.dirty.value).toBe(true);
    const token = ed.captureSavePoint();

    // User continues editing while async save is in flight.
    ed.edit(() => {
      ed.area.value.blocks[0].x = 160;
    });
    expect(ed.markSaved(token)).toBe(false);
    expect(ed.dirty.value).toBe(true);

    // Undoing back to the submitted snapshot clears dirty automatically.
    ed.undo();
    expect(ed.dirty.value).toBe(false);
  });

  it("ignores stale save-point tokens from another document", () => {
    const ed = createEditor(makePlan("plan-1"));
    const oldToken = ed.captureSavePoint();

    ed.open(makePlan("plan-2", "Hall B"));
    ed.edit(() => {
      ed.area.value.blocks[0].x = 200;
    });
    expect(ed.markSaved(oldToken)).toBe(false);
    expect(ed.dirty.value).toBe(true);
  });

  it("keeps backward-compatible zero-arg markSaved()", () => {
    const ed = createEditor(makePlan());
    ed.edit(() => {
      ed.area.value.blocks[0].y = 140;
    });
    expect(ed.markSaved()).toBe(true);
    expect(ed.dirty.value).toBe(false);
  });
});

describe("createVisualFeed.reset()", () => {
  it("resets revision and optionally switches scope without recreating feed", () => {
    const applied: string[] = [];
    const feed = createVisualFeed("event-1", {
      setSeatStates: () => applied.push("full"),
      patchSeatStates: () => applied.push("patch"),
    });
    expect(
      feed.push(
        { scope: "event-1", revision: 0, changes: [["s1", { colorKey: "a" }]] },
        true,
      ),
    ).toBe("applied");
    expect(
      feed.push(
        { scope: "event-1", revision: 0, changes: [["s1", { colorKey: "b" }]] },
        false,
      ),
    ).toBe("stale");

    feed.reset("event-2");
    expect(feed.scope).toBe("event-2");
    expect(feed.revision).toBe(-1);
    expect(
      feed.push(
        { scope: "event-2", revision: 0, changes: [["s2", { colorKey: "c" }]] },
        true,
      ),
    ).toBe("applied");
    expect(applied).toEqual(["full", "full"]);
  });
});

describe("0.31 editor session boundaries", () => {
  it("rejects foreign, copied, duplicate, superseded and prior-open receipts", () => {
    const ed = createEditor(makePlan());
    const other = createEditor(makePlan());
    const old = ed.captureSavePoint();
    ed.edit(() => {
      ed.plan.value.name = "new";
    });
    const current = ed.captureSavePoint();
    expect(ed.markSaved({ ...current })).toBe(false);
    expect(ed.markSaved(other.captureSavePoint())).toBe(false);
    expect(ed.dirty.value).toBe(true);
    expect(ed.markSaved(current)).toBe(true);
    expect(ed.markSaved(current)).toBe(false);
    expect(ed.markSaved(old)).toBe(false);
    expect(ed.dirty.value).toBe(false);
    const prior = ed.captureSavePoint();
    ed.open(makePlan());
    expect(ed.markSaved(prior)).toBe(false);
    expect(ed.dirty.value).toBe(false);
    const stale = ed.captureSavePoint();
    ed.markSaved();
    expect(ed.markSaved(stale)).toBe(false);
    const late = ed.captureSavePoint();
    ed.destroy();
    expect(ed.markSaved(late)).toBe(false);
  });

  it("binds deferred writes to an exact base and retains it across failed edits", () => {
    const ed = createEditor(makePlan());
    const before = ed.editBase;
    const move = [{ op: "pose" as const, blockId: "blk-1", value: { x: 180 } }];
    const oldSnapshot = ed.snapshot();
    ed.open(makePlan());
    expect(() => ed.commit(oldSnapshot)).toThrow();
    expect(() => ed.execute(move, before)).toThrow();
    const base = ed.editBase;
    expect(() => ed.execute(move, { ...base })).toThrow();
    expect(() =>
      ed.edit(() => {
        ed.plan.value.areas = [];
      }),
    ).toThrow();
    expect(ed.editBase).toBe(base);
    expect(ed.execute(move, base)?.revision).toBe(1);
    ed.undo();
    expect(() => ed.execute(move, base)).toThrow();
    expect(ed.future.value).toHaveLength(1);
    ed.open(makePlan());
    expect(ed.future.value).toHaveLength(0);
    ed.redo();
    expect(ed.geometryRevision).toBe(0);
  });

  it("leaves gestures and redo intact on failed open, forbids saving a preview", () => {
    const ed = createEditor(makePlan());
    ed.edit(() => {
      ed.plan.value.name = "b";
    });
    ed.undo();
    const tx = ed.beginTransaction();
    tx.preview(() => {
      ed.plan.value.name = "preview";
    });
    expect(() => ed.captureSavePoint()).toThrow();
    expect(() => ed.markSaved()).toThrow();
    expect(() => ed.open({ ...makePlan(), bands: [] })).toThrow();
    expect(tx.active).toBe(true);
    expect(ed.plan.value.name).toBe("preview");
    tx.cancel();
    ed.redo();
    expect(ed.plan.value.name).toBe("b");
  });

  it("restores invalid callbacks, transaction commits and manual writes", () => {
    const ed = createEditor(makePlan());
    const before = ed.snapshot();
    const invalid = () => {
      ed.plan.value.metersPerUnit = 0;
    };
    invalid();
    expect(() => ed.commit(before)).toThrow();
    expect(() => ed.edit(invalid)).toThrow();
    const tx = ed.beginTransaction();
    tx.preview(invalid);
    expect(() => tx.commit()).toThrow();
    expect(() =>
      ed.edit(() => {
        ed.plan.value.areas[0].blocks = null!;
      }),
    ).toThrow();
    expect(ed.snapshot()).toBe(before);
    expect(ed.past.value).toHaveLength(0);
    expect(ed.geometryRevision).toBe(0);
    expect(ed.dirty.value).toBe(false);
  });
});

it("drops prior-scope responses after switching away and back with a new epoch", () => {
  const delivered: number[] = [];
  const feed = createVisualFeed("A:1", {
    setSeatStates(states) {
      delivered.push(states.get("s")!.flags!);
    },
    patchSeatStates() {
      throw Error("unexpected patch");
    },
  });
  const full = (scope: string, revision: number) =>
    feed.push({ scope, revision, changes: [["s", { flags: revision }]] }, true);
  full("A:1", 1);
  feed.reset("B:2");
  full("B:2", 2);
  feed.reset("A:3");
  expect(() => full("A:1", 9)).toThrow();
  expect(() => full("B:2", 12)).toThrow();
  expect(feed.revision).toBe(-1);
  full("A:3", 1);
  expect(delivered).toEqual([1, 2, 1]);
});
