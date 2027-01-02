import { expect, it, vi } from "vitest";
import { block, type Plan } from "@itagan/venue-model";
import { createEditor, createInteraction } from "../../packages/venue-core/src";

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
