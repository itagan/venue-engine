import { expect, it, vi } from "vitest";
import { block, type Plan } from "@itagan/venue-model";
import {
  createEditor,
  createInteraction,
  fanControls,
  joinWithAisle,
  mergeCurved,
  mergeGrids,
  splitGrid,
  splitRows,
} from "../../packages/venue-core/src";
import { world } from "@itagan/venue-geometry";
import { applyBend } from "../../packages/venue-interaction/src/editor-drag";
import { hitTest } from "../../packages/venue-interaction/src/editor-hit";

function fixture() {
  const blocks = [
    block("rows", "A", 0, 0, "b", { rows: 1, cols: 3 }),
    block("stage", "B", 200, 0, "b", { w: 80, h: 80 }),
    block("stage", "C", 400, 0, "b", { w: 80, h: 80 }),
  ];
  const plan: Plan = {
    id: "p",
    name: "P",
    metersPerUnit: 0.05,
    version: 1,
    bands: [
      { id: "b", name: "B", color: "#aaaaaa" },
      { id: "c", name: "C", color: "#ffffff" },
    ],
    areas: [{ id: "f", name: "F", elevation: 0, blocks }],
  };
  const notify = vi.fn();
  const ed = createEditor(plan, { notify });
  const [a, b, c] = blocks.map((x) => x.id);
  const lock = (blockId: string, value = true) =>
    ed.execute([{ blockId, op: "lock", value }]);
  const current = () => ed.area.value.blocks;
  return { ed, plan, notify, lock, a, b, c, current };
}
it("locks by command, persists through open, and can be undone or explicitly unlocked", () => {
  const { ed, a, lock, current, plan } = fixture();
  lock(a);
  expect(current()[0].locked).toBe(true);
  const copy = ed.exportPlan();
  ed.undo();
  expect(current()[0].locked).toBeFalsy();
  ed.redo();
  expect(current()[0].locked).toBe(true);
  ed.open(copy);
  expect(current()[0].locked).toBe(true);
  ed.select([a]);
  ed.nudge(20, 0);
  expect(current()[0].x).toBe(0);
  ed.duplicate();
  expect(current().at(-1)?.locked).toBeFalsy();
  lock(a, false);
  ed.select([a]);
  ed.nudge(20, 0);
  expect(current()[0].x).toBe(20);
  Object.assign(plan.areas[0].blocks[0], { locked: 1 });
  expect(() => ed.open(plan)).toThrow();
  expect(() => lock(a, 1 as unknown as boolean)).toThrow();
});
it("rejects locked edits atomically across commands, callbacks, legacy commit and previews", () => {
  const { ed, a, b, lock, current } = fixture();
  lock(a);
  const before = ed.exportPlan(),
    revision = ed.geometryRevision;
  const unchanged = () => {
    expect(ed.exportPlan()).toEqual(before);
    expect(ed.geometryRevision).toBe(revision);
    expect(ed.past.value).toHaveLength(1);
  };
  expect(() =>
    ed.execute([
      { blockId: b, op: "pose", value: { x: 99 } },
      { op: "lock", blockId: a, value: false },
      { op: "rows", blockId: a, value: { cols: 8 } },
    ]),
  ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));
  unchanged();
  expect(() =>
    ed.edit(() => {
      current()[0].overrides["0-0"] = { offset: { x: 1, y: 2 } };
    }),
  ).toThrow();
  unchanged();
  expect(() =>
    ed.edit(() => {
      current().shift();
    }),
  ).toThrow();
  unchanged();
  const tx = ed.beginTransaction();
  expect(() =>
    tx.preview(() => {
      current()[0].rotation++;
    }),
  ).toThrow();
  expect(tx.active).toBe(false);
  unchanged();
  const old = ed.snapshot();
  current()[0].rows++;
  expect(() => ed.commit(old)).toThrow();
  unchanged();
  ed.choose("seat");
  ed.select([ed.shapes.value[0].list[0].id]);
  ed.patchSeats({ disabled: true });
  ed.applyBand("c");
  expect(current()[0].overrides["0-0"]).toMatchObject({
    disabled: true,
    band: "c",
  });
});
it("skips locked members of mixed selection while allowing explicit selection", () => {
  const { ed, notify, a, b, c, lock, current } = fixture();
  lock(a);
  ed.selectAll();
  expect(ed.ids.value).toEqual([b, c]);
  ed.select([a, b, c]);
  ed.nudge(10, 0);
  expect(current().map((x) => x.x)).toEqual([0, 210, 410]);
  ed.align("x");
  expect(current().map((x) => x.x)).toEqual([0, 310, 310]);
  ed.remove();
  expect(current().map((x) => x.id)).toEqual([a]);
  expect(notify).toHaveBeenCalled();
});
it("protects a boundary and its fill together in both directions", () => {
  const { ed, plan, a, b, lock, current } = fixture();
  const [grid, zone] = plan.areas[0].blocks;
  zone.kind = "boundary";
  zone.x = 0;
  grid.boundaryId = b;
  ed.open(plan);
  for (const id of [a, b]) {
    lock(id);
    ed.select([a, b]);
    ed.nudge(4, 2);
    ed.remove();
    expect(
      current()
        .slice(0, 2)
        .map((x) => x.x),
    ).toEqual([0, 0]);
    expect(() =>
      ed.execute([{ op: "pose", blockId: id === a ? b : a, value: { x: 15 } }]),
    ).toThrow();
    lock(id, false);
  }
});
it("keeps locked blocks selectable but excludes them from drag, handles and marquee", () => {
  const { ed, b, lock, current } = fixture();
  lock(b);
  const input = createInteraction(ed, {
    worldAt: (e) => ({ x: e.clientX, y: e.clientY }),
    screenAt: (x, y) => ({ x, y }),
    scale: () => 1,
    origin: () => ({ x: 0, y: 0 }),
    pan() {},
    capture() {},
    release() {},
    hint() {},
    redraw() {},
  });
  function drag(x: number, y: number, X: number, Y: number) {
    const e = {
      clientX: x,
      clientY: y,
      pointerId: 1,
      button: 0,
      shiftKey: false,
      altKey: false,
    };
    input.down(e);
    input.move({ ...e, clientX: X, clientY: Y });
    input.end({ ...e, clientX: X, clientY: Y });
  }
  drag(200, 0, 230, 20);
  expect(ed.ids.value).toEqual([b]);
  drag(240, 40, 280, 80);
  expect(current()[1]).toMatchObject({ x: 200, w: 80 });
  expect(ed.geometryRevision).toBe(1);
  drag(100, -100, 300, 100);
  expect(ed.ids.value).toEqual([]);
});
it("protects nested writes, floor changes and scale but allows painting and independent copies", () => {
  const { ed, a, plan, current, lock } = fixture();
  plan.areas.push({ id: "other", name: "Other", elevation: 5, blocks: [] });
  plan.areas[0].blocks[0].overrides["0-0"] = { offset: { x: 1, y: 2 } };
  ed.open(plan);
  const priorSeats = ed.shapes.value[0].list;
  lock(a);
  expect(ed.shapes.value[0].list).toBe(priorSeats);
  expect(ed.shapes.value[0].geometryLocked).toBe(true);
  const before = ed.exportPlan();
  for (const edit of [
    () => {
      current()[0].overrides["0-0"].offset!.x++;
    },
    () => {
      ed.plan.value.metersPerUnit *= 2;
    },
    () => {
      ed.area.value.elevation++;
    },
    () => {
      delete current()[0].locked;
      current()[0].w++;
    },
  ]) {
    expect(() => ed.edit(edit)).toThrow(
      expect.objectContaining({ code: "ENTITY_LOCKED" }),
    );
    expect(ed.exportPlan()).toEqual(before);
  }
  expect(() =>
    ed.execute([{ op: "area", blockId: a, areaId: "other" }]),
  ).toThrow();
  expect(() => ed.dropArea()).toThrow();
  expect(ed.exportPlan()).toEqual(before);
  ed.select([a]);
  ed.applyBand("c");
  expect(current()[0].band).toBe("c");
  ed.newArea(true);
  expect(current()[0].locked).toBeFalsy();
  expect(ed.exportPlan().areas[0].blocks[0].locked).toBe(true);
});
it("keeps seat selection and annotations but rejects deleting or dragging a locked seat", () => {
  const { ed, a, lock, current } = fixture();
  lock(a);
  ed.choose("seat");
  ed.seatMove.value = true;
  const s = ed.shapes.value[0].list[0];
  const input = createInteraction(ed, {
    worldAt: (e) => ({ x: e.clientX, y: e.clientY }),
    screenAt: (x, y) => ({ x, y }),
    scale: () => 1,
    origin: () => ({ x: 0, y: 0 }),
    pan() {},
    capture() {},
    release() {},
    hint() {},
    redraw() {},
  });
  const e = {
    clientX: s.x,
    clientY: s.y,
    pointerId: 1,
    button: 0,
    altKey: false,
    shiftKey: false,
  };
  input.down(e);
  input.end({ ...e, clientX: s.x + 40 });
  expect(ed.ids.value).toEqual([s.id]);
  ed.remove();
  expect(current()[0].overrides).toEqual({});
  ed.selectAll();
  expect(ed.ids.value).toHaveLength(3);
  ed.patchSeats({ note: "reserved" });
  expect(current()[0].overrides[s.key].note).toBe("reserved");
  expect(() => ed.patchSeats({ removed: true })).toThrow();
});

it("throws ENTITY_LOCKED when shrinking a locked boundary instead of letting synchronizeFills swallow it", () => {
  const { ed, plan, a, b, lock, current } = fixture();
  const [grid, zone] = plan.areas[0].blocks;
  zone.kind = "boundary";
  zone.x = 0;
  zone.w = 200;
  zone.h = 100;
  grid.boundaryId = b;
  ed.open(plan);
  lock(b);
  const before = ed.exportPlan();
  expect(() =>
    ed.edit(() => {
      current()[1].w = 5;
      current()[1].h = 5;
    }),
  ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));
  expect(ed.exportPlan()).toEqual(before);
  expect(ed.geometryRevision).toBe(1);
  // Also protect against adding/re-linking another block onto a locked boundary.
  const extra = block("rows", "Extra", 0, 0, "b", { rows: 1, cols: 2 });
  extra.boundaryId = b;
  expect(() => ed.add(extra)).toThrow(
    expect.objectContaining({ code: "ENTITY_LOCKED" }),
  );
  expect(ed.exportPlan()).toEqual(before);
  const loose = block("rows", "Loose", 300, 0, "b", { rows: 1, cols: 2 });
  ed.add(loose);
  const beforeRelink = ed.exportPlan();
  expect(() =>
    ed.edit(() => {
      const target = current().find((x) => x.id === loose.id)!;
      target.boundaryId = b;
    }),
  ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));
  expect(ed.exportPlan()).toEqual(beforeRelink);
  expect(a).toBeTruthy();
});

it("skips locked blocks during moveArea and notifies when skipping locked seats on remove", () => {
  const { ed, notify, plan, a, b, lock, current } = fixture();
  plan.areas.push({ id: "f2", name: "F2", elevation: 4, blocks: [] });
  ed.open(plan);
  lock(a);
  // Mixed selection moves only unlocked blocks.
  ed.select([a, b]);
  ed.moveArea("f2");
  expect(notify).toHaveBeenCalledWith("已跳过锁定对象");
  expect(ed.plan.value.areas[0].blocks.map((x) => x.id)).toContain(a);
  expect(ed.plan.value.areas[1].blocks.map((x) => x.id)).toEqual([b]);
  // All-locked selection stays on original floor without throwing.
  ed.switchArea(0);
  const rev = ed.geometryRevision;
  notify.mockClear();
  ed.select([a]);
  ed.moveArea("f2");
  expect(notify).toHaveBeenCalledWith("已跳过锁定对象");
  expect(ed.plan.value.areas[0].blocks.map((x) => x.id)).toContain(a);
  expect(ed.geometryRevision).toBe(rev);
  // Seat-mode remove notifies when locked block seats are skipped.
  notify.mockClear();
  ed.choose("seat");
  const lockedSeat = ed.shapes.value.find((o) => o.b.id === a)!.list[0];
  ed.select([lockedSeat.id]);
  ed.remove();
  expect(notify).toHaveBeenCalledWith("已跳过锁定对象");
  expect(current().find((x) => x.id === a)!.overrides).toEqual({});
});

it("checks overlap against locked fan neighbors in mixed selections and blocks ring grips", () => {
  const { ed, lock } = fixture();
  ed.createFanSection({ rows: 2, firstRowSeats: 4, angle: 40, x: 0, y: 0 });
  const fanAId = ed.ids.value[0];
  ed.appendFan(1, 0);
  const fanBId = ed.ids.value[0];
  lock(fanAId);
  ed.select([fanAId, fanBId]);
  const [fanA, fanB] = ed.area.value.blocks.filter(
    (x) => x.id === fanAId || x.id === fanBId,
  );
  // Ensure editor-hit does not expose ring-level fan grip when a ring member is locked.
  const hit = hitTest(
    { x: fanB.x, y: fanB.y - 20 },
    {
      shapes: ed.shapes.value,
      chosen: ed.chosen.value,
      selected: ed.selected.value,
      ringSelection: ed.ringSelection.value,
      tool: "select",
      scale: 1,
      seatAt: () => undefined,
    },
  );
  expect(hit?.grip).toBeUndefined();
  // Calling applyBend with only unlocked fanB in poses must still collide against locked fanA in chosen.
  const gripFrom = world(fanB, fanControls(fanB, 1).right);
  const res = applyBend(
    {
      mode: "bend",
      grip: "right",
      from: gripFrom,
      to: { x: fanA.x, y: fanA.y },
      screen: { x: 0, y: 0 },
      base: [],
      id: 1,
      poses: [
        {
          b: fanB,
          x: fanB.x,
          y: fanB.y,
          rotation: fanB.rotation,
          w: fanB.w,
          h: fanB.h,
          rows: fanB.rows,
          cols: fanB.cols,
          curve: fanB.curve,
          gap: fanB.gap,
          fanAngle: fanB.fanAngle,
          layout: fanB.layout,
        },
      ],
    },
    { x: fanA.x, y: fanA.y },
    fanA.x - gripFrom.x,
    fanA.y - gripFrom.y,
    false,
    ed.area.value.blocks,
    new Set([fanA.id, fanB.id]),
  );
  expect(res.redraw).toBe(false);
  expect(res.tooltip).toBe("已到相邻看台边界");
});

it("rolls back active drag gestures cleanly via transaction without leaking stale overrides", () => {
  const { ed, a, b, current } = fixture();
  ed.choose("seat");
  ed.seatMove.value = true;
  const s = ed.shapes.value[0].list[0];
  const initialOverrides = structuredClone(current()[0].overrides);
  const input = createInteraction(ed, {
    worldAt: (e) => ({ x: e.clientX, y: e.clientY }),
    screenAt: (x, y) => ({ x, y }),
    scale: () => 1,
    origin: () => ({ x: 0, y: 0 }),
    pan() {},
    capture() {},
    release() {},
    hint() {},
    redraw() {},
  });
  const e = {
    clientX: s.x,
    clientY: s.y,
    pointerId: 1,
    button: 0,
    altKey: false,
    shiftKey: false,
  };
  input.down(e);
  input.move({ ...e, clientX: s.x, clientY: s.y + 24 });
  expect(current()[0].overrides[s.key]?.offset?.y).toBe(24);
  input.cancel();
  expect(current()[0].overrides).toEqual(initialOverrides);
  expect(ed.past.value).toHaveLength(0);
  // Also verify move gesture rollback restores coordinates without advancing revision.
  ed.choose("select");
  const rev = ed.geometryRevision;
  const stage = current().find((x) => x.id === b)!;
  const m = {
    clientX: stage.x,
    clientY: stage.y,
    pointerId: 2,
    button: 0,
    altKey: false,
    shiftKey: false,
  };
  input.down(m);
  input.move({ ...m, clientX: stage.x + 50, clientY: stage.y + 30 });
  expect(current().find((x) => x.id === b)!.x).toBe(250);
  input.cancel();
  expect(current().find((x) => x.id === b)).toMatchObject({ x: 200, y: 0 });
  expect(ed.geometryRevision).toBe(rev);
  expect(ed.past.value).toHaveLength(0);
  expect(ed.isLocked(a)).toBe(false);
});

it("rejects split and merge operations on locked blocks", () => {
  const a = block("rows", "L", 0, 0, "b", { rows: 2, cols: 6 });
  a.locked = true;
  const b = block("rows", "R", a.gap * 6, 0, "b", { rows: 2, cols: 4 });
  expect(() => splitGrid(a, 3)).toThrow(
    expect.objectContaining({ code: "ENTITY_LOCKED" }),
  );
  expect(() => splitRows(a, 3)).toThrow(
    expect.objectContaining({ code: "ENTITY_LOCKED" }),
  );
  expect(() => mergeGrids(a, b)).toThrow(
    expect.objectContaining({ code: "ENTITY_LOCKED" }),
  );
  expect(() => joinWithAisle(a, b)).toThrow(
    expect.objectContaining({ code: "ENTITY_LOCKED" }),
  );
  const arcA = block("rows", "ArcA", 0, 0, "b", {
    rows: 2,
    cols: 4,
    curve: 20,
    rowWidths: [4, 4],
  });
  const arcB = block("rows", "ArcB", 100, 0, "b", {
    rows: 2,
    cols: 4,
    curve: 20,
    first: 5,
    rowWidths: [4, 4],
  });
  arcA.locked = true;
  expect(() => mergeCurved(arcA, arcB)).toThrow(
    expect.objectContaining({ code: "ENTITY_LOCKED" }),
  );
});

it("exposes isLocked() for directly and indirectly locked blocks", () => {
  const { ed, plan, a, b, c, lock } = fixture();
  const [grid, zone] = plan.areas[0].blocks;
  zone.kind = "boundary";
  zone.x = 0;
  grid.boundaryId = b;
  ed.open(plan);
  expect(ed.isLocked(a)).toBe(false);
  expect(ed.isLocked(b)).toBe(false);
  expect(ed.isLocked("missing")).toBe(false);
  lock(b);
  expect(ed.isLocked(b)).toBe(true);
  expect(ed.isLocked(a)).toBe(true);
  expect(ed.isLocked(c)).toBe(false);
});

it("does not block unrelated edits when a locked linked fill is offset from its boundary (BUG-006)", () => {
  const free = block("rows", "Free", -200, 0, "b", {
    id: "b-free",
    rows: 2,
    cols: 3,
  });
  const bound = block("boundary", "Bound", 0, 240, "b", {
    id: "b-bound",
    w: 300,
    h: 160,
  });
  const linked = block("rows", "Linked", 0, 270, "b", {
    id: "b-linked-locked",
    rows: 2,
    cols: 4,
    boundaryId: "b-bound",
    locked: true,
  });
  const plan: Plan = {
    version: 1,
    id: "bug-006",
    name: "BUG-006",
    metersPerUnit: 0.05,
    bands: [
      { id: "b", name: "B", color: "#0088ff" },
      { id: "c", name: "C", color: "#10b981" },
    ],
    areas: [
      {
        id: "f1",
        name: "F1",
        elevation: 0,
        blocks: [free, bound, linked],
      },
    ],
  };
  const ed = createEditor(plan);
  const byBlockId = (id: string) =>
    ed.area.value.blocks.find((x) => x.id === id);

  // Unrelated commands, nudge, and remove all succeed without ENTITY_LOCKED.
  ed.execute([{ op: "lock", blockId: "b-free", value: true }]);
  expect(ed.isLocked("b-free")).toBe(true);
  ed.execute([{ op: "lock", blockId: "b-free", value: false }]);
  ed.execute([{ op: "block", blockId: "b-free", value: { name: "Updated" } }]);
  expect(byBlockId("b-free")?.name).toBe("Updated");
  ed.execute([{ op: "rows", blockId: "b-free", value: { cols: 5 } }]);
  expect(byBlockId("b-free")?.cols).toBe(5);
  ed.select(["b-free"]);
  ed.nudge(10, 0);
  expect(byBlockId("b-free")?.x).toBe(-190);
  expect(byBlockId("b-linked-locked")?.y).toBe(270);

  // Style update on boundary propagates band while keeping offset locked fill untouched.
  ed.execute([{ op: "block", blockId: "b-bound", value: { band: "c" } }]);
  expect(byBlockId("b-linked-locked")?.band).toBe("c");
  expect(byBlockId("b-linked-locked")?.y).toBe(270);

  // Moving or shrinking the locked boundary or linked fill is still rejected.
  expect(() =>
    ed.execute([{ op: "pose", blockId: "b-bound", value: { y: 260 } }]),
  ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));
  expect(() =>
    ed.execute([{ op: "block", blockId: "b-bound", value: { w: 120 } }]),
  ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));
  expect(() =>
    ed.execute([{ op: "pose", blockId: "b-linked-locked", value: { y: 240 } }]),
  ).toThrow(expect.objectContaining({ code: "ENTITY_LOCKED" }));

  // Removing unrelated free block succeeds.
  ed.select(["b-free"]);
  ed.remove();
  expect(byBlockId("b-free")).toBeUndefined();
  expect(byBlockId("b-linked-locked")?.y).toBe(270);

  // Pre-existing dangling boundaryId on a locked block does not break unrelated edits.
  const danglingPlan: Plan = {
    ...plan,
    id: "bug-006-dangling",
    areas: [
      {
        id: "f1",
        name: "F1",
        elevation: 0,
        blocks: [
          block("rows", "Free", -200, 0, "b", {
            id: "b-free",
            rows: 2,
            cols: 3,
          }),
          block("rows", "Dangling", 0, 270, "b", {
            id: "b-dangling",
            rows: 1,
            cols: 2,
            boundaryId: "missing-bound",
            locked: true,
          }),
        ],
      },
    ],
  };
  const edDangling = createEditor(danglingPlan);
  edDangling.execute([{ op: "lock", blockId: "b-free", value: true }]);
  expect(
    edDangling.area.value.blocks.find((x) => x.id === "b-dangling")?.boundaryId,
  ).toBe("missing-bound");

  // Unlocked linked boundary move still syncs its unlocked grid to boundary pose.
  const unlockedPlan: Plan = {
    ...plan,
    id: "bug-006-unlocked",
    areas: [
      {
        id: "f1",
        name: "F1",
        elevation: 0,
        blocks: [
          block("boundary", "Bound", 0, 240, "b", {
            id: "b-bound",
            w: 300,
            h: 160,
          }),
          block("rows", "Linked", 0, 270, "b", {
            id: "b-linked",
            rows: 2,
            cols: 4,
            boundaryId: "b-bound",
          }),
        ],
      },
    ],
  };
  const edUnlocked = createEditor(unlockedPlan);
  edUnlocked.execute([{ op: "pose", blockId: "b-bound", value: { y: 300 } }]);
  expect(edUnlocked.area.value.blocks.find((x) => x.id === "b-linked")?.y).toBe(
    300,
  );
});
