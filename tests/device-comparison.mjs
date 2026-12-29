import assert from "node:assert/strict";
import { compareDevice } from "../scripts/compare-device.mjs";
let stamp = Date.now();
function report(version, mountHitMs = 100, centerNumberMs = 100) {
  return {
    schema: 1,
    version,
    results: [
      [undefined, 1.65],
      ["threshold", 1.64],
      ["threshold", 1.65],
      ["threshold", 1.7],
    ].flatMap(([probe, scale]) =>
      Array.from({ length: 5 }, (_, i) => ({
        trial: i + 1,
        time: new Date(++stamp).toISOString(),
        mode: "自动",
        leftoverCanvas: 0,
        config: { probe, seats: 10000, scale, policy: "settle" },
        session: {
          mountHitMs,
          screen: { width: 390, height: 400 },
          backend: { backend: "canvas" },
        },
        environment: { userAgent: "test", dpr: 2 },
        transition: {
          actualScale: scale,
          firstHitMs: 80,
          hitMatches: true,
          zoomHitMatches: true,
          zoomRecoveryBusy: false,
          recoveryWindowBusy: false,
          labelProbe: probe && {
            passed: true,
            sampledFrames: 5,
            validFrames: 2,
            settledInk: scale === 1.64 ? 0 : 8,
            centerNumberMs: scale === 1.64 ? null : centerNumberMs,
            fullDetailMs: 200,
            sweep:
              scale === 1.65
                ? [1.7, 1.65, 1.64].map((z) => ({
                    targetScale: z,
                    actualScale: z,
                    hitMatches: true,
                    ink: z >= 1.65 ? 8 : 0,
                  }))
                : [],
          },
        },
        phases: ["往返拖动", "连续缩放"].map((name) => ({
          name,
          p95RawMs: 16,
        })),
      })),
    ),
  };
}
assert.equal(compareDevice(report("0.40.0"), report("0.41.0")).status, "pass");
const base = () => report("0.41.0"),
  rc = (...args) => report("0.42.0", ...args);
const a = base(),
  b = rc(111);
assert.equal(compareDevice(a, rc(110)).status, "pass");
assert.equal(compareDevice(a, b).status, "retest");
assert.equal(compareDevice(a, b, base(), rc(111)).status, "blocked");
assert.equal(compareDevice(a, b, base(), rc(100, 111)).status, "retest");
assert.equal(compareDevice(a, b, base(), rc()).status, "pass");
assert.throws(() => compareDevice(a, b, a, b));
assert.throws(() => compareDevice(a, rc(0)));
assert.throws(() => compareDevice(a, rc(100, null)));
b.results[0].environment.dpr = 3;
assert.throws(() => compareDevice(a, b));
b.results.shift();
assert.throws(() => compareDevice(a, b));

for (const mutate of [
  (r) => r.results.splice(5, 1),
  (r) => (r.results[10].transition.labelProbe.settledInk = 0),
  (r) => (r.results[10].transition.firstHitMs = null),
  (r) => (r.results[5].transition.labelProbe.settledInk = 10),
  (r) => (r.results[10].transition.labelProbe.fullDetailMs = null),
  (r) => (r.version = "0.41.0"),
  (r) => (r.results[5].transition.labelProbe.centerNumberMs = 17),
  (r) => (r.results[10].transition.labelProbe.validFrames = 0),
  (r) => (r.results[10].transition.labelProbe.sweep[2].ink = 64),
  (r) => (r.results[10].transition.labelProbe.sweep[1].hitMatches = false),
  (r) => (r.results[10].transition.labelProbe.sweep = []),
  (r) => (r.results[15].transition.labelProbe.centerNumberMs = 201),
  (r) => (r.results[0].phases[0].p95RawMs = null),
]) {
  const candidate = rc();
  mutate(candidate);
  assert.throws(() => compareDevice(a, candidate));
}

// Reports from the previous comparison predate the settled-frame probe.
const legacy = report("0.40.0");
for (const row of legacy.results) {
  delete row.transition.firstHitMs;
  if (row.transition.labelProbe) delete row.transition.labelProbe.settledInk;
}
assert.equal(compareDevice(legacy, base()).status, "pass");
function asymmetric(r, drag) {
  for (const row of r.results) {
    row.phases[0].p95RawMs = drag;
    row.phases[1].p95RawMs = 50;
  }
  return r;
}
assert.deepEqual(
  compareDevice(asymmetric(base(), 10), asymmetric(rc(), 12)).rounds[0].over,
  ["dragP95Ms"],
);
for (const [scale, field, expected] of [
  [1.64, "fullDetailMs", "belowFullDetailMs"],
  [1.7, "centerNumberMs", "aboveCenterNumberMs"],
]) {
  const candidate = rc();
  for (const row of candidate.results)
    if (row.config.scale === scale) row.transition.labelProbe[field] *= 1.15;
  assert.deepEqual(compareDevice(base(), candidate).rounds[0].over, [expected]);
}

// The current report schema is shared by successive SDK lines.
for (const version of ["0.43.0-rc.1", "0.44.0-rc.1", "0.45.0-rc.1"]) {
  assert.equal(compareDevice(report("0.42.0"), report(version)).status, "pass");
}
assert.equal(compareDevice(report("0.43.0"), report("0.43.1")).status, "pass");
assert.throws(() => compareDevice(report("0.44.0"), report("0.43.0")));
assert.throws(() => compareDevice(report("0.42.0"), report("0.42.0-rc.1")));
assert.throws(() =>
  compareDevice(
    report("0.42.0"),
    report("0.43.0-rc.1"),
    report("0.42.0"),
    report("0.44.0-rc.1"),
  ),
);
