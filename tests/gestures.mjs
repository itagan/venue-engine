import assert from "node:assert/strict";
import { createGestures, box } from "@itagan/venue-interaction";
assert.equal(typeof window, "undefined");
const sample = (pointerId, clientX, pointerType = "touch", button = 0) => ({
  pointerId,
  clientX,
  clientY: 30,
  pointerType,
  button,
});
const moves = [],
  taps = [],
  actions = [];
const camera = (m) => moves.push(m);
const input = createGestures({ camera, tap: (e) => taps.push(e.pointerId) });
assert.equal(input.begin(sample(1, 0, "mouse", 2)), false);
input.begin(sample(1, 0, "mouse"));
input.end(sample(1, 4, "mouse"));
input.begin(sample(2, 0));
input.end(sample(2, 8));
assert.deepEqual(taps, [1, 2]);
input.begin(sample(3, 0));
input.move(sample(3, 12));
input.move(sample(3, 0));
input.end(sample(3, 0));
assert.equal(moves.length, 2);
input.begin(sample(4, 10));
input.begin(sample(5, 30));
assert.equal(input.begin(sample(6, 15)), false);
input.move(sample(5, 50));
assert.deepEqual(moves.at(-1), {
  from: { x: 20, y: 30 },
  to: { x: 30, y: 30 },
  factor: 2,
});
input.end(sample(4, 10));
input.move(sample(5, 51));
input.end(sample(5, 51));
assert.equal(moves.at(-1).from.x, 50);
input.begin(sample(7, 10));
input.cancel(7);
input.end(sample(7, 10));
assert.deepEqual(taps, [1, 2]);
const editor = createGestures({
  camera,
  tools: {
    down: (e) => actions.push("start" + e.clientX),
    move: () => actions.push("move"),
    end: () => actions.push("end"),
    cancel: () => actions.push("rollback"),
  },
});
editor.begin(sample(1, 0));
editor.begin(sample(2, 10));
editor.end(sample(2, 10));
editor.end(sample(1, 0));
assert.deepEqual(actions, []);
editor.begin(sample(1, 0));
editor.move(sample(1, 30));
editor.begin(sample(2, 85));
editor.cancel();
editor.end(sample(1, 0));
assert.deepEqual(actions, ["start0", "move", "rollback"]);
editor.begin(sample(3, 17));
editor.end(sample(3, 17));
assert.deepEqual(actions.slice(-2), ["start17", "end"]);
editor.begin(sample(4, 5, "mouse"));
editor.cancel(5);
editor.end(sample(4, 5, "mouse"));
assert.deepEqual(actions.slice(-2), ["start5", "end"]);
assert.ok(box({ x: 10, y: 10 }, { x: 2, y: 1 }).contains({ x: 2, y: 5 }));
console.log(
  "Mouse and touch transitions, thresholds, capture loss, rollback and pinch anchors passed",
);
