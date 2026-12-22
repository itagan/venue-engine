import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PACKAGES = [
  "@itagan/venue-engine",
  "@itagan/venue-seating",
  "@itagan/venue-three",
];

function parseOutDir(argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--out" && argv[i + 1]) return resolve(argv[i + 1]);
    if (arg.startsWith("--out=")) return resolve(arg.slice("--out=".length));
  }
  return undefined;
}

const root = resolve(import.meta.dirname, "..");
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
const fullCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: root,
  encoding: "utf8",
}).trim();
const dirty =
  execFileSync("git", ["status", "--porcelain", "--untracked-files=no"], {
    cwd: root,
    encoding: "utf8",
  }).trim().length > 0;

console.log(
  `[pack:all] building workspace at ${commit}${dirty ? " (dirty)" : ""}...`,
);
execFileSync("npm", ["run", "build"], { cwd: root, stdio: "inherit" });

const outDir =
  parseOutDir(process.argv.slice(2)) ??
  mkdtempSync(join(tmpdir(), `venue-packs-${commit}-`));
mkdirSync(outDir, { recursive: true });

const results = [];
for (const pkg of PACKAGES) {
  const raw = execFileSync(
    "npm",
    ["pack", "--json", "-w", pkg, "--pack-destination", outDir],
    { cwd: root, encoding: "utf8" },
  );
  const [info] = JSON.parse(raw);
  results.push({
    name: info.name,
    version: info.version,
    filename: info.filename,
    size: info.size,
    shasum: info.shasum,
    integrity: info.integrity,
  });
}

console.log(`[pack:all] packed ${results.length} packages into ${outDir}`);
console.log(
  JSON.stringify(
    {
      commit: fullCommit,
      shortCommit: commit,
      dirty,
      outDir,
      packages: results,
    },
    null,
    2,
  ),
);
