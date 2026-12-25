// Guards the 14 public entrypoints and their exported value/type surface against accidental breaking changes.
// Run after `npm run build`:
//   node tests/api-surface.mjs          verify against reviews/public-api-surface.json
//   node tests/api-surface.mjs --write  refresh baseline snapshot
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { entries } from "./docs-reference.mjs";

const SNAPSHOT_PATH = "reviews/public-api-surface.json";
const list = entries();
assert.equal(list.length, 14, `expected 14 public entries, got ${list.length}`);

const version = list[0].version;
for (const e of list) {
  assert.equal(e.version, version, `version mismatch on ${e.name}`);
}

const current = {
  version,
  entryCount: list.length,
  entries: Object.fromEntries(
    list
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((e) => [e.name, { values: e.values, types: e.types }]),
  ),
};

if (process.argv.includes("--write")) {
  writeFileSync(SNAPSHOT_PATH, JSON.stringify(current, null, 2) + "\n");
  console.log(
    `api-surface baseline written: ${current.entryCount} entries @ ${version}`,
  );
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8"));
assert.equal(
  baseline.version,
  current.version,
  `api-surface baseline version drift: ${baseline.version} !== ${current.version}`,
);

const missingEntries = Object.keys(baseline.entries).filter(
  (name) => !(name in current.entries),
);
const addedEntries = Object.keys(current.entries).filter(
  (name) => !(name in baseline.entries),
);
assert.deepEqual(
  missingEntries,
  [],
  `breaking removal of public entries: ${missingEntries.join(", ")}`,
);
assert.deepEqual(
  addedEntries,
  [],
  `unsynced new public entries (run --write): ${addedEntries.join(", ")}`,
);

for (const [name, expected] of Object.entries(baseline.entries)) {
  const actual = current.entries[name];
  const removedValues = expected.values.filter(
    (v) => !actual.values.includes(v),
  );
  const removedTypes = expected.types.filter((t) => !actual.types.includes(t));
  const addedValues = actual.values.filter((v) => !expected.values.includes(v));
  const addedTypes = actual.types.filter((t) => !expected.types.includes(t));

  assert.deepEqual(
    removedValues,
    [],
    `breaking removal of value exports in ${name}: ${removedValues.join(", ")}`,
  );
  assert.deepEqual(
    removedTypes,
    [],
    `breaking removal of type exports in ${name}: ${removedTypes.join(", ")}`,
  );
  assert.deepEqual(
    addedValues,
    [],
    `unsynced value exports in ${name} (run --write): ${addedValues.join(", ")}`,
  );
  assert.deepEqual(
    addedTypes,
    [],
    `unsynced type exports in ${name} (run --write): ${addedTypes.join(", ")}`,
  );
}

console.log(
  `api-surface ok: ${current.entryCount} entries verified @ ${version}`,
);
