// Node CPU benchmark for 20 known-ID patches followed by one color snapshot.
// Both paths receive the same inputs and apply the same complete seat states.
import assert from "node:assert/strict";
import {
  createSeatStateStore,
  diffSeatStates,
} from "../packages/venue-engine/dist/scene.js";

const count = 60_000;
const colors = new Map(
  Array.from({ length: count }, (_, i) => [String(i), "free"]),
);
const initial = new Map(
  [...colors].map(([id, colorKey]) => [id, { colorKey, flags: 1, alpha: 0.8 }]),
);
const singleUpdates = Array.from({ length: 20 }, (_, i) => String(i));
const previous = new Map(colors);
for (const id of singleUpdates) previous.set(id, "held");
const next = new Map(previous);
next.set("59000", "held");

function measure(colorOnly) {
  const store = createSeatStateStore(initial);
  for (const id of singleUpdates)
    store.patch([[id, { ...store.get(id), colorKey: "held" }]]);
  let recordsBuilt = 0;
  const start = performance.now();
  const changes = colorOnly
    ? diffSeatStates(previous, next, {
        getState(id) {
          recordsBuilt++;
          return store.get(id);
        },
      })
    : diffSeatStates(
        new Map(store.entries()),
        new Map(
          [...next].map(([id, colorKey]) => {
            recordsBuilt++;
            return [id, { ...store.get(id), colorKey }];
          }),
        ),
      );
  const dirty = store.patch(changes);
  const ms = performance.now() - start;
  assert.deepEqual([...dirty], ["59000"]);
  for (const [id, colorKey] of next) {
    const state = store.get(id);
    assert.equal(state.colorKey, colorKey);
    assert.equal(state.flags, 1);
    assert.equal(state.alpha, 0.8);
  }
  return { ms, recordsBuilt };
}

const results = { normalized: [], colorOnly: [] };
for (let round = 0; round < 12; round++) {
  // Alternate order so a given path does not always run before its comparator.
  for (const colorOnly of round % 2 ? [true, false] : [false, true]) {
    const trial = measure(colorOnly);
    if (round >= 2) results[colorOnly ? "colorOnly" : "normalized"].push(trial);
  }
}
for (const [path, samples] of Object.entries(results)) {
  const times = samples.map(({ ms }) => ms).sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      path,
      medianMs: (times[4] + times[5]) / 2,
      recordsBuilt: samples[0].recordsBuilt,
      times,
    }),
  );
}
