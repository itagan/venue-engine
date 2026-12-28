import assert from "node:assert/strict";
import {
  objectGesture,
  objectAt,
  objectHandle,
} from "@itagan/venue-interaction";
const a = { id: "a", x: 0, y: 0, w: 40, h: 20, rotation: 0 };
const b = { ...a, id: "b", x: 100, y: 100 };
const items = [a, b, { ...b, id: "c", x: 200, locked: true }];
const before = JSON.stringify(items);
assert.equal(objectAt([{ ...a, rotation: 90 }], { x: 0, y: 17 }).id, "a");
assert.deepEqual(objectGesture(items, [], a, 1)(a).ids, ["a"]);
assert.equal(objectGesture(items, [], a, 1)({ x: 2, y: 0 }).change, undefined);
assert.deepEqual(objectGesture(items, ["a"], b, 1, true)(b).ids, ["a", "b"]);
assert.deepEqual(objectGesture(items, ["a", "b"], b, 1, true)(b).ids, ["a"]);
assert.deepEqual(
  objectGesture(items, [], { x: 120, y: 130 }, 1)({ x: -10, y: -20 }).ids,
  ["a", "b"],
);
assert.equal(objectGesture(items, ["a", "c"], a, 1)(b).change, undefined);
const drag = objectGesture(items, [], a, 1);
assert.equal(drag({ x: 97, y: 15 }).change.delta.x, 100);
assert.equal(drag({ x: 97, y: 15 }, false).change.delta.x, 97);
assert.equal(
  objectGesture(items, [], a, 3)({ x: 97, y: 15 }).change.delta.x,
  97,
);
const turn = objectGesture(items, ["a", "b"], objectHandle(a, 2), 2);
assert.deepEqual(turn({ x: 25, y: 1 }).change, {
  ids: ["a", "b"],
  degrees: 90,
  delta: { x: 0, y: 0 },
});
assert.ok(turn({ x: 25, y: 1 }, false).change.degrees > 90);
assert.equal(turn(a).change, undefined);
assert.throws(() => objectGesture([a, a], [], a, 1));
assert.throws(() => objectGesture(items, [], a, 0));
assert.equal(JSON.stringify(items), before);

import {
  constrainFeature,
  drawFeature,
  featureAt,
  nudgeDelta,
  placeCaptions,
} from "@itagan/venue-interaction";
const room = { width: 10, depth: 8 },
  zone = { id: "zone", x: 5, z: 4, width: 6, depth: 4, edgeOnly: true };
assert.equal(featureAt([zone], { x: 5, y: 4 }, 0.1), undefined);
assert.equal(featureAt([zone], { x: 2.05, y: 4 }, 0.1), zone);
assert.equal(
  featureAt([{ ...zone, locked: true }], { x: 2, y: 4 }, 0.1),
  undefined,
);
assert.deepEqual(drawFeature(room, { x: 11, y: 9 }, { x: 4, y: 4 }), {
  x: 7,
  z: 6,
  width: 6,
  depth: 4,
});
assert.equal(drawFeature(room, { x: 0, y: 0 }, { x: 0.04, y: 3 }), undefined);
assert.equal(constrainFeature(room, { ...zone, width: 20 }), undefined);
assert.equal(constrainFeature(room, { ...zone, x: 6.9, wall: true }).x, 7);
assert.equal(constrainFeature(room, { ...zone, z: 3, wall: true }).z, 2);
assert.deepEqual(nudgeDelta("ArrowLeft", false, 3), { x: -0.3, y: 0 });
assert.deepEqual(nudgeDelta("ArrowDown", true, 2), { x: 0, y: 2 });
assert.equal(nudgeDelta("ArrowUp", false, Infinity), undefined);
assert.equal(nudgeDelta("a", true, 1), undefined);
const label = { x: 30, y: 30, width: 30, text: "桌", priority: 1 },
  other = { ...label, text: "席", priority: 2 };
assert.deepEqual(placeCaptions([other, label], 100, 100), [label]);
assert.equal(
  placeCaptions(
    [{ ...other, alternatives: [{ x: 30, y: 60 }] }, label],
    100,
    100,
  )[1].y,
  60,
);
assert.equal(
  placeCaptions([label], 100, 100, 1, [{ x: 20, y: 20, w: 20, h: 20 }]).length,
  0,
);
assert.equal(
  placeCaptions([label, { ...other, full: true }], 100, 100, 0)[0].text,
  "席",
);
assert.equal(
  placeCaptions(
    Array.from({ length: 10000 }, () => label),
    100,
    100,
  ).length,
  1,
);
const wallSnap = objectGesture([a], [], a, 1, false, [b])({ x: 98, y: 20 });
assert.equal(wallSnap.change.delta.x, 100);
assert.ok(wallSnap.guides.some((g) => g.gap > 0));

import {
  resolveEditorShortcut,
  constrainDrag,
} from "@itagan/venue-interaction";
assert.equal(
  resolveEditorShortcut({ key: "Z", metaKey: true, shiftKey: true }),
  "redo",
);
assert.equal(resolveEditorShortcut({ key: "z", ctrlKey: true }), "undo");
assert.equal(
  resolveEditorShortcut({ key: "Delete", isComposing: true }),
  undefined,
);
assert.equal(
  resolveEditorShortcut({ key: "Backspace", defaultPrevented: true }),
  undefined,
);
assert.equal(
  resolveEditorShortcut({ key: "a", ctrlKey: true, altKey: true }),
  undefined,
);
assert.deepEqual(nudgeDelta("ArrowRight", false, 3, 10), { x: 3, y: 0 });
assert.equal(nudgeDelta("ArrowLeft", true, 2, -1), undefined);
assert.deepEqual(constrainDrag(2, -2, true), { x: 2, y: 0, axis: "x" });
// A nearby guide on the locked axis must not pull the object off its row.
const lockedDrag = objectGesture([a, { ...b, y: 2 }], [], a, 1);
assert.deepEqual(lockedDrag({ x: 98, y: 15 }, true, true).change.delta, {
  x: 100,
  y: 0,
});
assert.deepEqual(lockedDrag({ x: 98, y: 15 }, false, true).change.delta, {
  x: 98,
  y: 0,
});
assert.deepEqual(lockedDrag({ x: 1, y: 12 }, false, true).change.delta, {
  x: 0,
  y: 12,
});
assert.deepEqual(lockedDrag({ x: 1, y: 12 }, false).change.delta, {
  x: 1,
  y: 12,
});
