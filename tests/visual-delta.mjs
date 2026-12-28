import assert from "node:assert/strict";
import { createSceneSync } from "@itagan/venue-engine/scene";
import { visualDelta } from "../examples/docs/visual-delta.ts";
const states = new Map(),
  overlays = new Map();
const colors = new Map([
    ["0", "green"],
    ["1", "red"],
  ]),
  notes = new Set(["0"]);
let reads = 0,
  fail = false;
const source = {
  state(id) {
    reads++;
    return colors.has(id)
      ? { colorKey: colors.get(id), flags: 7, alpha: 0.7, color: "#123456" }
      : null;
  },
  overlay(id) {
    return notes.has(id)
      ? { icon: { url: "icon", offset: { x: 1, y: 2 } } }
      : null;
  },
};
const apply = (map, changes) => {
  for (const [id, v] of changes)
    if (v) map.set(id, v);
    else map.delete(id);
};
const sync = createSceneSync({
  patchMarkers() {},
  patchSeatStates(changes) {
    apply(states, changes);
  },
  patchSeatOverlays(changes) {
    apply(overlays, changes);
    for (const [, v] of changes) if (v) v.icon.offset.x = 99;
    if (fail) throw Error("interrupted");
  },
});
const q = visualDelta(sync, source);
q.flush({
  seatStates: new Map([...colors.keys()].map((id) => [id, source.state(id)])),
  seatOverlays: new Map([...notes].map((id) => [id, source.overlay(id)])),
});
assert.equal(sync.snapshot().seatOverlays.get("0").icon.offset.x, 1);
const before = reads;
for (let i = 0; i < 20; i++) {
  colors.set("1", String(i));
  q.mark("1");
}
notes.add("1");
fail = true;
assert.throws(() => q.flush(), /interrupted/);
fail = false;
q.flush();
assert.equal(reads - before, 2);
assert.deepEqual(states.get("1"), source.state("1"));
assert.equal(sync.snapshot().seatOverlays.get("1").icon.offset.x, 1);
colors.delete("0");
notes.delete("0");
q.mark("0");
q.flush();
assert(!states.has("0") && !overlays.has("0"));
fail = true;
assert.throws(
  () => q.flush({ seatStates: new Map(), seatOverlays: new Map() }),
  /interrupted/,
);
assert.throws(() => q.flush(), /snapshot/);
fail = false;
q.flush({ seatStates: new Map(), seatOverlays: new Map() });
assert.equal(sync.seatStates.size, 0);
assert.equal(sync.seatOverlays.size, 0);

// A same-size replacement can still remove an ID.
q.flush({
  seatStates: new Map([["a", { flags: 1 }]]),
  seatOverlays: new Map(),
});
q.flush({
  seatStates: new Map([["b", { flags: 1 }]]),
  seatOverlays: new Map(),
});
assert.deepEqual([...states.keys()], ["b"]);
