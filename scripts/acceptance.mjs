// SDK-only scenarios. Keep the browser jobs serial so that they don't share GPU load.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  appendFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
const { values } = parseArgs({
  options: {
    full: { type: "boolean" },
    baseline: { type: "string" },
    only: { type: "string" },
    rounds: { type: "string" },
    out: { type: "string" },
  },
});
const rounds = Number(values.rounds ?? (values.full ? 5 : 1));
assert.ok(
  Number.isSafeInteger(rounds) && rounds > 0,
  "rounds must be a positive integer",
);
const baseline = values.baseline && realpathSync(values.baseline);
const roots = baseline ? [baseline, process.cwd()] : [process.cwd()];
const versions = roots.map((root) => {
  const dir = join(root, "packages/venue-engine");
  const file = realpathSync(join(dir, "dist/index.js"));
  assert.equal(
    realpathSync(join(root, "node_modules/@itagan/venue-engine/dist/index.js")),
    file,
    "Build and link each SDK workspace first",
  );
  return JSON.parse(readFileSync(join(dir, "package.json"))).version;
});
if (baseline)
  assert.notEqual(
    baseline,
    realpathSync("."),
    "Baseline must be a separate SDK checkout",
  );
const out = resolve(values.out ?? "test-results/acceptance");
mkdirSync(out, { recursive: true });
const save = (name, txt) => writeFileSync(join(out, name), txt);
const report = {
  status: "incomplete",
  versions,
  rounds,
  performanceComparison: !!baseline && rounds >= 3,
  scenarios: [],
  warnings: [],
};
const flush = () =>
  save("summary.json", JSON.stringify(report, null, 2) + "\n");
flush();
save("samples.jsonl", "");
function run(file, env, args = []) {
  return execFileSync(process.execPath, ["tests/" + file + ".mjs", ...args], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      ...process.env,
      VENUE_PROJECT: process.cwd(),
      BASELINE: baseline ?? "",
      ROUNDS: String(rounds),
      TRACE_GL: "",
      LEGACY: "",
      LANDSCAPE: "",
      MIXED: "",
      CHINESE: "",
      LETTERS: "",
      ...env,
    },
  })
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
}
const entries = roots.map((root) =>
  run("entry-consumption", { VENUE_PROJECT: root }, ["getSeatPitchStats"]),
);
save("entries.json", JSON.stringify(entries, null, 2) + "\n");
function median(nums) {
  const sorted = nums.sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return Number(
    ((sorted[i] + sorted[Math.floor((sorted.length - 1) / 2)]) / 2).toFixed(2),
  );
}
function summarize(rows) {
  assert.equal(rows.length, rounds);
  return {
    mount: median(rows.map((r) => r.mountMs)),
    construct: median(rows.map((r) => r.constructMs)),
    mountAfterCreate: median(rows.map((r) => r.mountMs - r.constructMs)),
    peakAnimationCpu: median(
      rows.map((r) =>
        Math.max(
          0,
          ...r.frames.filter((f) => f[0] === "animation").map((f) => f[2]),
        ),
      ),
    ),
    peakCpu: median(
      rows.map((r) =>
        Math.max(
          ...r.frames.filter((f) => f[0] === "recovery").map((f) => f[2]),
        ),
      ),
    ),
    pitch: median(rows.map((r) => r.pitchMs)),
    first: median(rows.map((r) => r.rail[0][1])),
    pan: median(rows.flatMap((r) => r.rail.slice(14).map((x) => x[1]))),
    settle: median(rows.map((r) => r.settle)),
    frameP95: median(rows.map((r) => r.p95)),
    peakDetail: median(
      rows.map((r) =>
        Math.max(
          ...r.frames.filter((f) => f[0] === "recovery").map((f) => f[3]),
        ),
      ),
    ),
    longFrames: rows.reduce((n, r) => n + r.long, 0),
  };
}
const scenarios = values.full
  ? [
      ["numeric", "2000,60000,100000", {}],
      ["legacy", "100000", { LEGACY: "1" }],
      ["landscape", "100000", { LEGACY: "1", LANDSCAPE: "1" }],
      ["letters", "100000", { LETTERS: "1" }],
      ["chinese", "100000", { CHINESE: "1" }],
      ["mixed", "100000", { MIXED: "1" }],
    ]
  : [
      ["numeric", "2000", {}],
      ["mixed-landscape", "10000", { LEGACY: "1", LANDSCAPE: "1", MIXED: "1" }],
    ];
const selected = values.only?.split(",");
const cases = scenarios
  .map(([name, sizes, env]) => [
    name,
    sizes
      .split(",")
      .filter((n) => !selected || selected.includes(name + "-" + n))
      .join(","),
    env,
  ])
  .filter(([, sizes]) => sizes);
if (selected)
  assert.equal(
    cases.reduce((total, [, sizes]) => total + sizes.split(",").length, 0),
    selected.length,
    "Unknown or duplicate scenario. Check --full and --only name-size.",
  );
for (const [name, sizes, env] of cases) {
  const data = run("render-benchmark", { SIZES: sizes, ...env });
  for (const row of data)
    appendFileSync(
      join(out, "samples.jsonl"),
      JSON.stringify({ name, ...row }) + "\n",
    );
  for (const n of sizes.split(",").map(Number)) {
    const rows = data.filter((r) => r.n === n);
    assert.equal(rows.length, rounds * roots.length);
    const { chrome, renderer } = rows[0];
    for (const r of rows) {
      assert.equal(r.chrome, chrome);
      assert.equal(r.renderer, renderer);
    }
    for (let i = 0; i < rounds; i++) {
      const pair = roots.map((_, version) =>
        rows.find((r) => r.version === version && r.trial === i),
      );
      assert.ok(pair.every(Boolean));
      if (baseline) {
        assert.deepEqual(pair[0].stats, pair[1].stats, "Seat pitch drift");
        assert.deepEqual(
          pair[0].rail.map((x) => x[2]),
          pair[1].rail.map((x) => x[2]),
          "Rail count drift",
        );
      }
    }
    const metrics = roots.map((_, i) =>
      summarize(rows.filter((r) => r.version === i)),
    );
    if (baseline && rounds >= 3) {
      for (const [key, delta] of Object.entries({
        mount: 3,
        first: 1,
        pan: 0.2,
        settle: 10,
        frameP95: 2,
        peakDetail: 2,
      })) {
        const a = metrics[0][key],
          b = metrics[1][key];
        if (b - a > delta && b > a * 1.1)
          report.warnings.push({ name, n, key, from: a, to: b });
      }
    }
    report.scenarios.push({ name, n, chrome, renderer, metrics });
    flush();
    console.log(name, n, metrics);
  }
}
report.status = report.warnings.length ? "review" : "passed";
flush();
if (report.warnings.length)
  console.warn("Repeat flagged scenarios on the same device:", report.warnings);
console.log(join(out, "summary.json"));
