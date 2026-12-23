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
const retry = () => publish(packages, ".", fakeNpm, "v" + version);
assert.throws(retry, /second package interrupted/);
interrupt = false;
retry();
retry();
assert.deepEqual(attempts, [
  "engine.tgz",
  "seating.tgz",
  "seating.tgz",
  "three.tgz",
]);
assert.throws(() => publish(packages, ".", fakeNpm, "v1.0.0"), /tag/);
const record = registry.values().next().value;
record["dist-tags"].alpha = "0.15.0-alpha.0";
assert.throws(retry, /dist-tag mismatch/);
record["dist.integrity"] = "other";
assert.throws(retry, /integrity mismatch/);
for (const stdout of ["", JSON.stringify({ error: { code: "E401" } })]) {
  assert.throws(
    () =>
      publish(packages, ".", ([cmd]) => {
        assert.equal(cmd, "view");
        throw Object.assign(Error("query failed"), { stdout });
      }),
    /query failed/,
  );
}
assert.equal(attempts.length, 4);
console.log("publish retry simulation passed");
