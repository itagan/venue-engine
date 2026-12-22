import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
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

/** 三包版本必须一致，否则直接报错退出，避免版本漂移。 */
function assertVersionsAligned() {
  const versions = PACKAGES.map((name) => {
    const dir = name.replace("@itagan/", "");
    const pkg = JSON.parse(
      readFileSync(join(root, "packages", dir, "package.json"), "utf8"),
    );
    return { name, version: pkg.version, deps: pkg.dependencies ?? {} };
  });
  const errors = [];
  const expected = versions[0].version;
  for (const v of versions)
    if (v.version !== expected)
      errors.push(`${v.name}@${v.version} != ${versions[0].name}@${expected}`);
  for (const v of versions)
    for (const [dep, range] of Object.entries(v.deps))
      if (PACKAGES.includes(dep) && range !== expected)
        errors.push(
          `${v.name} depends on ${dep}@${range}, expected ${expected}`,
        );
  if (errors.length) {
    console.error(
      `[pack:all] package versions are not aligned:\n  ${errors.join("\n  ")}`,
    );
    process.exit(1);
  }
  return expected;
}
const alignedVersion = assertVersionsAligned();
console.log(`[pack:all] package versions aligned at ${alignedVersion}`);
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
