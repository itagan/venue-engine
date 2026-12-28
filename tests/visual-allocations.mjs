// node --import tsx tests/visual-allocations.mjs <0.41.0 dist directory>
// Sample cumulative allocations (including collected objects) independently of wall time.
import assert from "node:assert/strict";
import { Session } from "node:inspector/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createSceneSync } from "@itagan/venue-engine/scene";
import { visualDelta } from "../examples/docs/visual-delta.ts";
const base = await import(
  pathToFileURL(resolve(process.argv[2], "scene.js")).href
);
const ids = Array.from({ length: 60000 }, (_, i) => String(i));
const notes = new Set(ids.filter((_, i) => i % 20 === 0));
const inputs = [new Map(ids.map((id) => [id, "green"]))];
for (let i = 0; i < 20; i++)
  inputs.push(new Map(inputs.at(-1)).set(String(i), "red"));
const inspector = new Session();
inspector.connect();
const interval = 16384;
async function run(known, sample) {
  let current = inputs[0];
  const state = (id) => ({ colorKey: current.get(id) });
  const overlay = (id) => (notes.has(id) ? { badgeColor: "#fea000" } : null);
  const sync = (known ? createSceneSync : base.createSceneSync)({
    patchMarkers() {},
    patchSeatStates() {},
    setSeatStates() {},
    patchSeatOverlays() {},
  });
  const queue = visualDelta(sync, { state, overlay });

  const materialize = () => {
    const values = new Map();
    for (const id of ids) if (notes.has(id)) values.set(id, overlay(id));
    return values;
  };
  const snapshotOfSource = () => {
    const full = new Map();
    for (const id of ids) full.set(id, state(id));
    return { seatStates: full, seatOverlays: materialize() };
  };
  sync.update(snapshotOfSource());
  if (sample)
    await inspector.post("HeapProfiler.startSampling", {
      samplingInterval: interval,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
  const start = performance.now();
  for (let i = 0; i < 20; i++) {
    const last = current;
    current = inputs[i + 1];
    if (known) {
      queue.mark(ids[i]);
      queue.flush();
    } else {
      const diff = new Map();
      for (const [id, key] of current)
        if (last.get(id) !== key) diff.set(id, { colorKey: key });
      for (const id of last.keys()) if (!current.has(id)) diff.set(id, null);
      sync.seatStates.patch(diff);
      sync.seatOverlays.update(materialize());
    }
  }
  const deltaMs = performance.now() - start;
  const replacement = snapshotOfSource();
  const submit = performance.now();
  if (known) queue.flush(replacement);
  else sync.update(replacement);
  const fullMs = performance.now() - submit;
  const prepareMs = submit - start - deltaMs;
  let bytes = 0;
  if (sample) {
    const { profile } = await inspector.post("HeapProfiler.stopSampling");
    for (const x of profile.samples) bytes += x.size;
  }
  const snapshot = sync.snapshot();
  assert.equal(snapshot.seatStates.size, ids.length);
  assert.equal(snapshot.seatOverlays.size, notes.size);
  for (const id of ids) {
    assert.equal(snapshot.seatStates.get(id).colorKey, current.get(id));
    assert.equal(
      snapshot.seatOverlays.get(id)?.badgeColor,
      overlay(id)?.badgeColor,
    );
  }
  return sample ? { bytes } : { deltaMs, prepareMs, fullMs };
}
const rounds = [];
try {
  for (const k of [true, false]) await run(k, false);
  for (let i = 0; i < 5; i++) {
    const row = {};
    for (const k of [i % 2 === 0, i % 2 !== 0])
      row[k ? "knownIds" : "snapshotDiff"] = {
        ...(await run(k, false)),
        ...(await run(k, true)),
      };
    rounds.push(row);
  }
  console.log(
    JSON.stringify({ node: process.version, interval, rounds }, null, 2),
  );
} finally {
  inspector.disconnect();
}
