import assert from "node:assert/strict";
import { createViewerPipeline } from "../packages/venue-renderer/src/viewer-pipeline.ts";

const frames = new Map();
let id = 0;
globalThis.requestAnimationFrame = (fn) => {
  frames.set(id, fn);
  return id++;
};
globalThis.cancelAnimationFrame = (key) => frames.delete(key);
globalThis.document = Object.assign(new EventTarget(), { hidden: false });
const canvas = new EventTarget();
const events = [];
function tick() {
  assert.equal(frames.size, 1);
  const [key, fn] = frames.entries().next().value;
  frames.delete(key);
  fn();
}
let fail = false;
const pipe = createViewerPipeline(true, {
  paint() {
    if (fail) throw Error("paint");
    if (!events.length) pipe.redraw();
    events.push("paint");
  },
  afterPaint: () => events.push("after"),
  viewport: () => events.push("viewport"),
  resetInput: () => events.push("reset"),
  rebuild: () => events.push("rebuild"),
  trim: () => events.push("trim"),
  error: (e) => events.push(e.message + " error"),
});
pipe.attach(canvas);
pipe.restored.add(() => events.push("restored"));
pipe.redraw();
pipe.redraw(true);
tick();
assert.deepEqual(events.splice(0), ["paint", "after", "viewport"]);
assert.equal(frames.size, 1);
for (let n = 0; n < 2; n++) canvas.dispatchEvent(new Event("webglcontextlost"));
pipe.redraw();
assert.equal(frames.size, 0);
document.hidden = true;
document.dispatchEvent(new Event("visibilitychange"));
canvas.dispatchEvent(new Event("webglcontextrestored"));
assert.equal(frames.size, 0);
document.hidden = false;
document.dispatchEvent(new Event("visibilitychange"));
fail = true;
tick();
assert.equal(pipe.state.restores, 0);
fail = false;
pipe.redraw();
tick();
assert.deepEqual(events, [
  "reset",
  "trim",
  "rebuild",
  "paint error",
  "paint",
  "restored",
  "after",
  "viewport",
]);
assert.deepEqual(pipe.state, {
  draws: 2,
  losses: 1,
  restores: 1,
  recovering: false,
  lost: false,
});
pipe.redraw();
pipe.destroy();
canvas.dispatchEvent(new Event("webglcontextlost"));
pipe.redraw();
assert.equal(frames.size, 0);
assert.equal(pipe.state.losses, 1);
