import { spawn } from "node:child_process";
import { availableParallelism } from "node:os";

const TESTS = [
  { cmd: "node", file: "tests/device-comparison.mjs" },
  { cmd: "tsx", file: "tests/visual-session.mjs" },
  { cmd: "tsx", file: "tests/visual-delta.mjs" },
  { cmd: "node", file: "tests/release-recovery.mjs" },
  { cmd: "node", file: "tests/publish.mjs" },
  { cmd: "node", file: "tests/editor-sequence.mjs" },
  { cmd: "tsx", file: "tests/object-gestures.mjs" },
  { cmd: "tsx", file: "tests/viewer-pipeline.mjs" },
  { cmd: "tsx", file: "tests/editor-tools.mjs" },
  { cmd: "tsx", file: "tests/viewer-tiles.mjs" },
  { cmd: "tsx", file: "tests/gestures.mjs" },
  { cmd: "tsx", file: "tests/sdk.mjs" },
  { cmd: "tsx", file: "tests/next.mjs" },
  { cmd: "node", file: "tests/three.mjs" },
  { cmd: "node", file: "tests/marker-index.mjs" },
  { cmd: "node", file: "tests/solver-limits.mjs" },
  { cmd: "node", file: "tests/solver-pool.mjs" },
  { cmd: "node", file: "tests/solver-backends.mjs" },
  { cmd: "node", file: "tests/sightlines.mjs" },
  { cmd: "node", file: "tests/seating-presets.mjs" },
  { cmd: "node", file: "tests/document-v2.mjs" },
  { cmd: "node", file: "tests/venue-error.mjs" },
  { cmd: "node", file: "tests/polygon-holes.mjs" },
  { cmd: "node", file: "tests/docs-facts.mjs" },
  { cmd: "node", file: "tests/api-surface.mjs" },
  { cmd: "node", file: "tests/api-contracts.mjs" },
  { cmd: "node", file: "tests/package-boundaries.mjs" },
  { cmd: "node", file: "examples/performance-ticketing/demo.mjs" },
  { cmd: "node", file: "examples/exhibition-booths/demo.mjs" },
];

const filters = process.argv.slice(2);
const selected = filters.length
  ? TESTS.filter((t) => filters.some((f) => t.file.includes(f)))
  : TESTS;

if (!selected.length) {
  console.error("No test matched filters:", filters.join(", "));
  process.exit(1);
}

const useTsx = selected.some((t) => t.cmd === "tsx");
const tsxBin = "node_modules/.bin/tsx";
const workers = Math.max(
  1,
  Math.min(selected.length, Math.min(4, availableParallelism())),
);

function runOne(entry) {
  const start = performance.now();
  const executable = entry.cmd === "tsx" && useTsx ? tsxBin : process.execPath;
  return new Promise((resolve) => {
    const child = spawn(executable, [entry.file], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code, signal) => {
      resolve({
        file: entry.file,
        ok: code === 0,
        code,
        signal,
        ms: Math.round(performance.now() - start),
        stdout,
        stderr,
      });
    });
  });
}

const started = performance.now();
const queue = [...selected];
const results = [];

await Promise.all(
  Array.from({ length: workers }, async () => {
    while (queue.length) {
      const entry = queue.shift();
      const res = await runOne(entry);
      results.push(res);
      const tag = res.ok ? "PASS" : "FAIL";
      console.log(`${tag} ${res.file} (${res.ms}ms)`);
    }
  }),
);

const failed = results.filter((r) => !r.ok);
const totalMs = Math.round(performance.now() - started);
console.log(
  `\n${results.length - failed.length}/${results.length} passed in ${totalMs}ms (workers=${workers})`,
);

if (failed.length) {
  for (const r of failed) {
    console.error(`\n--- FAIL: ${r.file} (exit=${r.code ?? r.signal}) ---`);
    if (r.stdout.trim()) console.error(r.stdout.trim());
    if (r.stderr.trim()) console.error(r.stderr.trim());
  }
  process.exit(1);
}
