import assert from "node:assert/strict";
import { basename } from "node:path";
import { publish } from "../scripts/publish.mjs";

const version = "0.16.0-alpha.1";
const packages = ["engine", "seating", "three"].map((name) => ({
  name: "@itagan/venue-" + name,
  version,
  filename: name + ".tgz",
  integrity: "sha512-" + name,
}));
const registry = new Map();
const attempts = [];
let interrupt = true;
function fakeNpm([command, target, ...args]) {
  if (command === "view") {
    if (!registry.has(target))
      throw Object.assign(Error("not found"), {
        stdout: JSON.stringify({ error: { code: "E404" } }),
      });
    return JSON.stringify(registry.get(target));
  }
  assert.equal(command, "publish");
  const p = packages.find((p) => p.filename === basename(target));
  attempts.push(p.filename);
  if (p === packages[1] && interrupt) throw Error("second package interrupted");
  assert.deepEqual(args, [
    "--access",
    "public",
    "--provenance",
    "--tag",
    "alpha",
  ]);
  registry.set(p.name + "@" + version, {
    "dist.integrity": p.integrity,
    "dist-tags": { alpha: version },
  });
}
const retry = () =>
  publish(packages, ".", fakeNpm, "v" + version, {
    maxAttempts: 1,
    sleep: async () => {},
  });
await assert.rejects(retry, /second package interrupted/);
interrupt = false;
await retry();
await retry();
assert.deepEqual(attempts, [
  "engine.tgz",
  "seating.tgz",
  "seating.tgz",
  "three.tgz",
]);
await assert.rejects(() => publish(packages, ".", fakeNpm, "v1.0.0"), /tag/);
const record = registry.values().next().value;
record["dist-tags"].alpha = "0.15.0-alpha.0";
await assert.rejects(retry, /dist-tag mismatch/);
record["dist.integrity"] = "other";
await assert.rejects(retry, /integrity mismatch/);
for (const stdout of ["", JSON.stringify({ error: { code: "E401" } })]) {
  await assert.rejects(
    () =>
      publish(packages, ".", ([cmd]) => {
        assert.equal(cmd, "view");
        throw Object.assign(Error("query failed"), { stdout });
      }),
    /query failed/,
  );
}
assert.equal(attempts.length, 4);

// Eventual-consistency retry succeeds when registry lags behind publish.
let laggingViews = 2;
const slept = [];
await publish(
  packages,
  ".",
  ([cmd, target]) => {
    if (cmd === "view") {
      if (target.startsWith(packages[0].name) && laggingViews > 0) {
        laggingViews--;
        throw Object.assign(Error("not found"), {
          stdout: JSON.stringify({ error: { code: "E404" } }),
        });
      }
      const p = packages.find((item) => target.startsWith(item.name));
      return JSON.stringify({
        "dist.integrity": p.integrity,
        "dist-tags": { alpha: version },
      });
    }
    return "";
  },
  "v" + version,
  { maxAttempts: 4, baseDelayMs: 10, sleep: async (ms) => slept.push(ms) },
);
assert.equal(laggingViews, 0);
assert.ok(slept.length >= 1);

// Slow CDN propagation (>8 retries) still succeeds under the default 16-attempt window.
let slowViews = 10;
const slowSleeps = [];
await publish(
  packages,
  ".",
  ([cmd, target]) => {
    if (cmd === "view") {
      if (target.startsWith(packages[0].name) && slowViews > 0) {
        slowViews--;
        throw Object.assign(Error("not found"), {
          stdout: JSON.stringify({ error: { code: "E404" } }),
        });
      }
      const p = packages.find((item) => target.startsWith(item.name));
      return JSON.stringify({
        "dist.integrity": p.integrity,
        "dist-tags": { alpha: version },
      });
    }
    return "";
  },
  "v" + version,
  { sleep: async (ms) => slowSleeps.push(ms) },
);
assert.equal(slowViews, 0);
assert.equal(slowSleeps.length, 9);
assert.ok(Math.max(...slowSleeps) <= 10000);
console.log("publish retry simulation passed");
