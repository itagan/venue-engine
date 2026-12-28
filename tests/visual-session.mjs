import assert from "node:assert/strict";
import { openVisualSession } from "../examples/docs/visual-session.ts";
function mounted(flat = true) {
  const seats = new Map(),
    overlays = new Map(),
    markers = new Map();
  const apply = (map) => (changes) => {
    for (const [id, state] of changes)
      if (state === null) map.delete(id);
      else map.set(id, state);
  };
  return {
    seats,
    overlays,
    markers,
    disposed: 0,
    dispose() {
      this.disposed++;
    },
    target: {
      patchMarkers: apply(markers),
      patchSeatStates: apply(seats),
      ...(flat ? { patchSeatOverlays: apply(overlays) } : {}),
    },
  };
}
const batch = (revision, scope = "A") => ({
  revision,
  scope,
  changes: [["s", { flags: revision }]],
});
const a = mounted();
const pulls = [];
let session = openVisualSession("A", a, (scope, min, signal) => {
  const p = Promise.withResolvers();
  pulls.push({ ...p, min, signal });
  return p.promise;
});
await session.receive(batch(0), true);
const first = session.receive(batch(2));
await Promise.resolve();
const second = session.receive(batch(6));
const delayed = session.receive(batch(1));
await session.receive(batch(100, "B"), true);
assert.equal(session.minimum, 6);
assert.equal(pulls.length, 1);
pulls[0].resolve(batch(2));
await Promise.resolve();
assert.equal(pulls[1].min, 6);
pulls[1].reject(Error("offline"));
await Promise.resolve();
pulls[2].resolve(batch(6));
await Promise.all([first, second, delayed]);
assert.equal(session.revision, 6);
const lost = session.receive(batch(10));
await Promise.resolve();
session.close();
assert.ok(pulls[3].signal.aborted);
const b = mounted();
const reopened = openVisualSession("A", b, async () => batch(0));
await reopened.receive(batch(0), true);
// Closing must settle callers without waiting for a non-cooperative loader.
await lost;
pulls[3].resolve(batch(11));
await Promise.resolve();
await session.receive(batch(12), true);
assert.equal(a.seats.get("s").flags, 6);
assert.equal(b.seats.get("s").flags, 0);
let attempts = 0;
const c = mounted();
const recovery = openVisualSession("C", c, async (_, min) => {
  attempts++;
  if (attempts <= 3) throw Error("offline");
  return batch(min, "C");
});
await assert.rejects(recovery.receive(batch(4, "C")), /offline/);
assert.equal(attempts, 3);
assert.equal(recovery.revision, -1);
await recovery.recover();
assert.equal(recovery.revision, 4);
recovery.close();
const late = Promise.withResolvers();
const old = reopened.switchTo(() => late.promise);
const failed = mounted();
failed.target.patchSeatStates = () => {
  throw Error("write");
};
await assert.rejects(
  reopened.switchTo(async () => failed),
  /write/,
);
assert.equal(failed.disposed, 1);
assert.equal(b.disposed, 0);
const abandoned = mounted();
late.resolve(abandoned);
assert.equal(await old, false);
assert.equal(abandoned.disposed, 1);
let current = b;
for (let i = 1; i <= 25; i++) {
  const spatial = mounted(false),
    flat = mounted();
  const switching = reopened.switchTo(async () => spatial);
  await reopened.receive(batch(i));
  await switching;
  assert.equal(current.disposed, 1);
  assert.equal(spatial.seats.get("s").flags, i);
  reopened.decorate({
    seatOverlays: [["s", i % 3 ? { label: String(i) } : null]],
    markers: [
      [
        "m",
        i % 2
          ? { id: "m", label: String(i), anchor: { kind: "seat", id: "s" } }
          : null,
      ],
    ],
  });
  await reopened.switchTo(async () => flat);
  assert.equal(flat.overlays.get("s")?.label, i % 3 ? String(i) : undefined);
  assert.equal(flat.markers.get("m")?.label, i % 2 ? String(i) : undefined);
  assert.deepEqual(flat.seats, spatial.seats);
  assert.equal(spatial.disposed, 1);
  current = flat;
}
reopened.close();
reopened.close();
assert.equal(current.disposed, 1);

// A newer authoritative full can supersede a poll even if the loader
// ignores cancellation. A failed target must leave the prior revision intact.
const screen = mounted();
const wait = Promise.withResolvers();
let signal;
const same = openVisualSession("A", screen, (_, min, request) => {
  signal = request;
  return wait.promise;
});
await same.receive(batch(0), true);
const stale = same.receive(batch(7));
await Promise.resolve();
await same.receive(batch(9), true);
assert.ok(signal.aborted);
await stale;
wait.resolve(batch(20));
await Promise.resolve();
assert.equal(same.revision, 9);
const normal = screen.target.patchSeatStates;
screen.target.patchSeatStates = (changes) => {
  normal(changes);
  throw Error("partial write");
};
await assert.rejects(same.receive(batch(10)), /partial write/);
assert.equal(same.revision, 9);
assert.equal(same.minimum, 10);
screen.target.patchSeatStates = normal;
await same.receive(batch(11), true);
assert.equal(same.revision, 11);
assert.equal(screen.seats.get("s").flags, 11);
same.close();
console.log("Visual recovery and 25 target round trips passed");
