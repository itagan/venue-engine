// Replay a failing prefix with EDITOR_SEED and EDITOR_STEPS.
import assert from "node:assert/strict";
import {
  block,
  createEditor,
  createEditorProjection,
  geometry,
} from "@itagan/venue-engine/core";
import { createSeatLookup } from "@itagan/venue-engine/geometry";
import {
  syncVenueDocumentFromPlan,
  toVenueDocument,
} from "@itagan/venue-engine";

function fixture() {
  const make = (kind, id, x, opts = {}) =>
    block(kind, id, x, 0, "std", { id, seatNamespace: id, cols: 4, ...opts });
  return {
    id: "hall",
    version: 1,
    name: "Hall",
    metersPerUnit: 0.05,
    bands: [
      { id: "std", name: "std", color: "#345678" },
      { id: "vip", name: "vip", color: "#885533" },
    ],
    areas: [
      {
        id: "a",
        name: "Lower",
        elevation: 0,
        blocks: [
          make("rows", "r", 0, {
            aisles: "2",
            overrides: { "0-1": { removed: true } },
          }),
          make("rows", "arc", 200, { curve: 18 }),
          make("stage", "device", 400, { objectType: "projector" }),
        ],
      },
      {
        id: "b",
        name: "Upper",
        elevation: 5,
        blocks: [make("table", "table", 0), make("standing", "zone", 200)],
      },
    ],
  };
}
const long = process.argv.includes("--long");
const steps = Number(process.env.EDITOR_STEPS ?? (long ? 1000 : 100));
const seeds = process.env.EDITOR_SEED
  ? [Number(process.env.EDITOR_SEED)]
  : Array.from({ length: long ? 100 : 20 }, (_, i) => i + 1);

for (const seed of seeds) {
  let state = seed;
  const rand = (n) => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * n);
  };
  const ed = createEditor(fixture());
  const hit = createSeatLookup();
  const projection = createEditorProjection(ed);
  let expected = ed.exportPlan(),
    saved = JSON.stringify(expected),
    doc = toVenueDocument(expected),
    revision = 0,
    events = 0;
  const past = [],
    future = [];
  ed.on("change", () => events++);
  for (let step = 1; step <= steps; step++) {
    const op = rand(13);
    try {
      const before = events;
      let emissions = 1;
      const owner = expected.areas.findIndex((a) =>
        a.blocks.some((b) => b.id === "r"),
      );
      const row = expected.areas[owner].blocks.find((b) => b.id === "r");
      if (op <= 5) {
        past.push(structuredClone(expected));
        if (past.length > 80) past.shift();
        future.length = 0;
        const cmd = { blockId: "r" };
        if (op === 0) {
          row.x += 1 + rand(12);
          row.rotation = (row.rotation + 15) % 360;
          ed.execute(
            [
              {
                ...cmd,
                op: "pose",
                value: { x: row.x, rotation: row.rotation },
              },
            ],
            ed.editBase,
          );
        } else if (op === 1) {
          row.band = row.band === "std" ? "vip" : "std";
          ed.edit(() => {
            ed.plan.value.areas[owner].blocks.find((b) => b.id === "r").band =
              row.band;
          });
        } else if (op === 2) {
          const changes = {
            "0-1": row.overrides["0-1"] ? null : { removed: true },
          };
          if (changes["0-1"]) row.overrides["0-1"] = { removed: true };
          else delete row.overrides["0-1"];
          ed.execute([{ ...cmd, op: "overrides", changes }]);
        } else if (op === 3) {
          expected.areas[owner].blocks = expected.areas[owner].blocks.filter(
            (b) => b.id !== "r",
          );
          expected.areas[1 - owner].blocks.push(row);
          ed.execute([
            { ...cmd, op: "area", areaId: expected.areas[1 - owner].id },
          ]);
        } else if (op === 4) {
          const blocks = expected.areas[0].blocks;
          const split = blocks.some((b) => b.id === "tail");
          const toggle = (list) => {
            const arc = list.find((b) => b.id === "arc");
            arc.cols = split ? 4 : 2;
            if (split)
              list.splice(
                list.findIndex((b) => b.id === "tail"),
                1,
              );
            else
              list.push(
                block("rows", "tail", 300, 0, "std", {
                  id: "tail",
                  seatNamespace: "tail",
                  cols: 2,
                }),
              );
          };
          toggle(blocks);
          ed.edit(() => toggle(ed.plan.value.areas[0].blocks));
        } else {
          const tx = ed.beginTransaction();
          row.y += 3;
          tx.preview(() => {
            ed.plan.value.areas[owner].blocks.find((b) => b.id === "r").y += 3;
          });
          tx.commit();
          emissions = 2;
        }
        revision++;
      } else if (op === 6 || op === 7) {
        const undo = op === 6,
          from = undo ? past : future,
          to = undo ? future : past;
        if (from.length) {
          to.push(expected);
          expected = from.pop();
          revision++;
        } else emissions = 0;
        ed.history(!undo);
      } else if (op === 8) {
        const tx = ed.beginTransaction();
        tx.preview(() => {
          ed.plan.value.name = "preview";
        });
        tx.cancel();
        emissions = 2;
      } else if (op === 9) {
        assert.throws(() =>
          ed.execute([
            { op: "pose", blockId: "r", value: { x: 104 } },
            { op: "area", blockId: "missing", areaId: "a" },
          ]),
        );
      } else if (op === 10) {
        saved = JSON.stringify(expected);
        ed.markSaved(ed.captureSavePoint());
        emissions = 0;
      } else if (op === 11) {
        ed.open(expected);
        saved = JSON.stringify(expected);
        revision = 0;
        past.length = future.length = 0;
      } else {
        ed.switchArea(owner);
        ed.select(["r"]);
        emissions = 0;
      }
      assert.equal(events - before, emissions);
      assert.deepEqual(ed.plan.value, expected);
      assert.equal(ed.geometryRevision, revision);
      assert.equal(ed.past.value.length, past.length);
      assert.equal(ed.future.value.length, future.length);
      assert.equal(ed.dirty.value, saved !== JSON.stringify(expected));
      if (emissions)
        doc = syncVenueDocumentFromPlan(doc, ed.plan.value, ed.lastChange);
      const full = toVenueDocument(expected);
      assert.deepEqual(doc, full);
      assert.deepEqual(projection.document, full);
      const area = expected.areas[ed.index.value];
      for (const id of ed.ids.value)
        assert.ok(
          area.blocks.some((b) => b.id === id),
          "stale selection " + id,
        );
      for (const [i, shape] of ed.shapes.value.entries()) {
        const fresh = geometry(area.blocks[i]);
        assert.deepEqual(shape.list, fresh.list);
        for (const seat of fresh.list)
          assert.equal(hit(shape, seat, 1)?.id, seat.id);
      }
    } catch (error) {
      console.error(
        "Replay: EDITOR_SEED=" +
          seed +
          " EDITOR_STEPS=" +
          step +
          " node tests/editor-sequence.mjs (op " +
          op +
          ")",
      );
      throw error;
    }
  }
  projection.dispose();
  ed.destroy();
}
console.log("Editor differential sequences passed", seeds.length, steps);
