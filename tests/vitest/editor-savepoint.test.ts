import { createEditorProjection } from "../../packages/venue-engine/src/projection";
import { describe, expect, it } from "vitest";
import { createEditor } from "../../packages/venue-core/src/editor";
import { createVisualFeed } from "../../packages/venue-engine/src/session";
import {
  block,
  readPlan,
  identityError,
  toVenueDocument,
  type Plan,
} from "@itagan/venue-model";
import { validateVenueDocument } from "@itagan/venue-model/viewer";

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

it.each([
  [
    "a deleted row style",
    (p: Plan) => {
      p.areas[0].blocks[0].rowBands = { 0: "deleted" };
    },
  ],
  [
    "a non-text floor name",
    (p: Plan) => {
      Reflect.set(p.areas[0], "name", 0);
    },
  ],
  [
    "a non-text palette color",
    (p: Plan) => {
      Reflect.set(p.bands[0], "color", null);
    },
  ],
] as const)(
  "rejects %s before advancing the editor or saving a new Plan",
  (_, corrupt) => {
    const ed = createEditor(makePlan());
    const baseline = ed.editBase;
    const receipt = ed.captureSavePoint();
    expect(() => ed.edit(() => corrupt(ed.plan.value))).toThrow(
      expect.objectContaining({ code: expect.stringMatching(/^INVALID_/) }),
    );
    expect(ed.editBase).toBe(baseline);

    const draft = ed.beginTransaction();
    draft.preview(() => corrupt(ed.plan.value));
    expect(() => draft.commit()).toThrow(
      expect.objectContaining({ code: expect.stringMatching(/^INVALID_/) }),
    );
    expect(ed.editBase).toBe(baseline);
    expect(ed.past.value).toEqual([]);
    expect(ed.markSaved(receipt)).toBe(true);

    const invalid = makePlan();
    corrupt(invalid);
    expect(() => createEditor(invalid)).toThrow(
      expect.objectContaining({ code: expect.stringMatching(/^INVALID_/) }),
    );
    expect(() => ed.open(invalid)).toThrow(
      expect.objectContaining({ code: expect.stringMatching(/^INVALID_/) }),
    );
    expect(ed.editBase).toBe(baseline);
    expect(ed.captureSavePoint().snapshot).toBe(receipt.snapshot);
    expect(
      validateVenueDocument(readPlan(receipt.snapshot).document),
    ).toBeUndefined();
  },
);

it("preserves legacy inherited row colors and validates explicit styles", () => {
  const p = makePlan();
  p.bands.push({ id: "b2", name: "Premium", color: "#123456" });
  const b = p.areas[0].blocks[0];
  b.rowBands = { 0: "", 1: "b2" };
  b.overrides["0-0"] = { removed: true };
  const { plan, document } = readPlan(JSON.stringify(p));
  expect(plan.areas[0].blocks[0].rowBands).toEqual(b.rowBands);
  expect(
    document.seats.filter((s) => s.rowIndex === 0).map((s) => s.styleId),
  ).toEqual(["b1", "b1", "b1"]);
  expect(
    document.seats.filter((s) => s.rowIndex === 1).map((s) => s.styleId),
  ).toEqual(["b2", "b2", "b2", "b2"]);
  expect(validateVenueDocument(document)).toBeUndefined();
});

it("rejects unknown style IDs at the direct editor inputs", () => {
  const ed = createEditor(makePlan());
  const origin = ed.editBase;
  expect(() => ed.applyBand("missing")).toThrow(
    expect.objectContaining({ code: "INVALID_ARGUMENT" }),
  );
  expect(ed.band.value).toBe("b1");
  ed.select(["blk-1"]);
  expect(() => ed.applyBand("missing")).toThrow(
    expect.objectContaining({ code: "INVALID_ARGUMENT" }),
  );
  ed.band.value = "missing";
  ed.brush.value = "row";
  expect(() => ed.paint(new Set([ed.shapes.value[0].list[0].id]))).toThrow(
    expect.objectContaining({ code: "INVALID_ARGUMENT" }),
  );
  expect(ed.editBase).toBe(origin);
  expect(ed.dirty.value).toBe(false);
});

it("keeps legacy fallback seat IDs coherent across rename, preview, save and rollback", () => {
  const input = makePlan();
  const originalBlock = input.areas[0].blocks[0];
  delete originalBlock.seatNamespace;
  delete originalBlock.seatIds;
  originalBlock.overrides["0-1"] = { removed: true };
  const original = JSON.stringify(input);
  const editor = createEditor(readPlan(original).plan);
  const projection = createEditorProjection(editor);
  function check(prefix: string) {
    const full = toVenueDocument(editor.exportPlan());
    expect(projection.document).toEqual(full);
    expect(editor.shapes.value[0].list.map((seat) => seat.id)).toEqual(
      full.seats.map((seat) => seat.id),
    );
    expect(full.seats.every((seat) => seat.id.startsWith(prefix + "/"))).toBe(
      true,
    );
    expect(full.seats.some((seat) => seat.id === prefix + "/0-1")).toBe(false);
  }

  check("blk-1");
  const initial = editor.captureSavePoint();
  const preview = editor.beginTransaction();
  preview.preview(() => {
    editor.area.value.blocks[0].id = "draft";
  });
  check("draft");
  preview.cancel();
  check("blk-1");

  editor.edit(() => {
    editor.area.value.blocks[0].id = "revised";
  });
  check("revised");
  const pending = editor.captureSavePoint();
  editor.edit(() => {
    editor.area.value.blocks[0].x += 5;
  });
  check("revised");
  expect(editor.markSaved(pending)).toBe(false);
  expect(editor.markSaved(initial)).toBe(false);
  expect(editor.dirty.value).toBe(true);
  editor.undo();
  expect(editor.dirty.value).toBe(false);
  expect(readPlan(pending.snapshot).document).toEqual(projection.document);

  const before = editor.editBase;
  expect(() =>
    editor.edit(() => {
      editor.area.value.blocks[0].seatIds = { "0-1": "revised/0-0" };
    }),
  ).toThrow(expect.objectContaining({ code: "INVALID_DOCUMENT" }));
  expect(editor.editBase).toBe(before);
  check("revised");
  editor.undo();
  check("blk-1");
  editor.redo();
  check("revised");
  editor.open(readPlan(original).plan);
  check("blk-1");
  expect(editor.markSaved(pending)).toBe(false);
  expect(editor.captureSavePoint().snapshot).toBe(original);
  projection.dispose();
});

it("restores nested geometry during a preview that still has a pose change", () => {
  const editor = createEditor(makePlan());
  const projection = createEditorProjection(editor);
  const b = editor.area.value.blocks[0];
  const tx = editor.beginTransaction();
  const check = () => {
    const full = toVenueDocument(editor.exportPlan());
    expect(projection.document).toEqual(full);
    expect(editor.shapes.value[0].list.map((s) => s.id)).toEqual(
      full.seats.map((s) => s.id),
    );
  };
  check();
  tx.preview(() => {
    b.x += 10;
    b.seatIds!["0-0"] = "temporary";
    b.overrides["0-1"] = { removed: true };
  });
  check();
  tx.preview(() => {
    delete b.seatIds!["0-0"];
    delete b.overrides["0-1"];
  });
  check();
  tx.commit();
  check();
  editor.undo();
  check();
  projection.dispose();
});

it("checks generated identities, overrides, hidden slots and the whole plan across floors", () => {
  const p = makePlan();
  const a = p.areas[0].blocks[0];
  delete a.seatIds;
  a.seatNamespace = "prefix/part";
  const b = block("table", "B", 200, 0, "b1", {
    id: "b",
    seatNamespace: "other",
    cols: 1,
  });
  p.areas.push({ id: "f2", name: "Second", elevation: 3, blocks: [b] });
  a.overrides["0-0"] = { removed: true };
  const ed = createEditor(p);
  const first = ed.editBase;
  for (const change of [
    { seatNamespace: a.seatNamespace },
    { id: "prefix/part/0-0" },
    { seatIds: { "0-0": "prefix/part/0-0" } },
    { id: a.id },
  ]) {
    expect(() =>
      ed.edit(() => Object.assign(ed.plan.value.areas[1].blocks[0], change)),
    ).toThrow();
    expect(ed.editBase).toBe(first);
    expect(ed.exportPlan()).toEqual(p);
  }
  // A shared namespace is valid when the overlapping slots have explicit unique IDs.
  b.seatNamespace = a.seatNamespace;
  b.seatIds = { "0-0": "override" };
  expect(() => createEditor(p)).not.toThrow();
});

it("keeps generated and enumerated identity checks equivalent on irregular layouts and safety limits", () => {
  const p = makePlan();
  const a = p.areas[0].blocks[0];
  for (const [rows, cols, extra] of [
    [3, 5, 2],
    [2, 4, -4],
    [1, 100001, 0],
    [100001, 1, 0],
    [3, 2, 0.5],
  ]) {
    Object.assign(a, { rows, cols, extra });
    delete a.seatIds;
    const result = identityError(p);
    a.seatIds = {};
    expect(identityError(p)).toBe(result);
  }
  p.areas[0].blocks = Array.from({ length: 11 }, (_, i) =>
    block("rows", "Seats", 0, 0, "b1", {
      id: String(i),
      rows: 100,
      cols: 1000,
    }),
  );
  expect(identityError(p)).toContain("超限");
});

it("checks sparse mapped and hidden IDs against objects and generated IDs in either order", () => {
  const p = makePlan();
  const a = p.areas[0].blocks[0];
  const other = block("rows", "B", 0, 0, "b1", {
    id: "other",
    seatNamespace: "other",
    rows: 1,
    cols: 2,
    seatIds: { "0-1": "custom" },
  });
  a.seatNamespace = "ns";
  a.overrides["0-0"] = { removed: true };
  for (const blocks of [
    [a, other],
    [other, a],
  ]) {
    p.areas[0].blocks = blocks;
    for (const id of ["custom", "other", "other/0-0", "ns/0-1", " "]) {
      a.seatIds = { "0-0": id };
      expect(identityError(p), id).toBeTruthy();
    }
    a.seatIds = { "0-0": "valid", "99999-0": "custom" };
    expect(identityError(p)).toBeUndefined();
    Object.defineProperty(a.seatIds, "0-0", {
      value: "other/0-0",
      enumerable: false,
    });
    expect(identityError(p)).toBeTruthy();
  }
});

it("handles sparse, dense, malformed keys, slash fallback and inherited seatIds identically", () => {
  const p = makePlan();
  const a = p.areas[0].blocks[0];
  const other = block("rows", "B", 0, 0, "b1", {
    id: "other",
    seatNamespace: "other",
    rows: 2,
    cols: 3,
    seatIds: {},
  });
  p.areas[0].blocks = [a, other];
  a.seatIds = {
    "01-0": "other",
    "0-01": "other",
    "0- 0": "other",
    "-0-0": "other",
    "99-0": "other",
    "0-99": "other",
    bad: "other",
    "0-0": "valid-a",
  };
  expect(identityError(p)).toBeUndefined();
  // Dense mapping
  a.seatIds = {};
  for (let r = 0; r < a.rows; r++)
    for (let c = 0; c < a.cols; c++) a.seatIds[`${r}-${c}`] = `d-${r}-${c}`;
  expect(identityError(p)).toBeUndefined();
  // Cross-block duplicate
  other.seatIds = { "1-2": "d-1-3" };
  expect(identityError(p)).toContain("d-1-3");
  // Slash collision fallback (conflicts with other/0-1)
  other.seatIds = {};
  a.seatIds["0-0"] = "other/0-1";
  expect(identityError(p)).toContain("other/0-1");
  // Block ID collision
  a.seatIds["0-0"] = "other";
  expect(identityError(p)).toContain("other");
  // Blank and non-string IDs
  a.seatIds["0-0"] = "   ";
  expect(identityError(p)).toBeTruthy();
  (a.seatIds as Record<string, unknown>)["0-0"] = 42;
  expect(identityError(p)).toBeTruthy();
  // Inherited property via prototype fallback
  const inherited = Object.create({ "0-0": "other/0-0" });
  a.seatIds = inherited;
  expect(identityError(p)).toContain("other/0-0");
});
