import assert from "node:assert/strict";
import { compareDevice } from "../scripts/compare-device.mjs";
let stamp = Date.now();
function report(version, mountHitMs = 100, centerNumberMs = 100) {
  return {
    schema: 1,
    version,
    results: [undefined, "threshold"].flatMap((probe) =>
      Array.from({ length: 5 }, (_, i) => ({
        trial: i + 1,
        time: new Date(++stamp).toISOString(),
        mode: "自动",
        leftoverCanvas: 0,
        config: { probe, seats: 10000, scale: 1.65, policy: "settle" },
        session: {
          mountHitMs,
          screen: { width: 390, height: 400 },
          backend: { backend: "canvas" },
        },
        environment: { userAgent: "test", dpr: 2 },
        transition: {
          actualScale: 1.65,
          hitMatches: true,
          zoomHitMatches: true,
          zoomRecoveryBusy: false,
          recoveryWindowBusy: false,
          labelProbe: probe && { centerNumberMs, fullDetailMs: 200 },
        },
        phases: ["往返拖动", "连续缩放"].map((name) => ({
          name,
          p95RawMs: 16,
        })),
      })),
    ),
  };
}
const base = () => report("0.40.0"),
  rc = (...args) => report("0.41.0-rc.1", ...args);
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
