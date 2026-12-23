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

/** 三包版本与发布元数据必须一致，否则直接报错退出，避免版本漂移或发布失败。 */
function assertVersionsAligned() {
  const versions = PACKAGES.map((name) => {
    const dir = name.replace("@itagan/", "");
    const pkg = JSON.parse(
      readFileSync(join(root, "packages", dir, "package.json"), "utf8"),
    );
    return { name, pkg };
  });
  const errors = [];
  const expected = versions[0].pkg.version;
  for (const { name, pkg } of versions) {
    if (pkg.version !== expected)
      errors.push(`${name}@${pkg.version} != ${versions[0].name}@${expected}`);
    if (pkg.private !== false)
      errors.push(`${name} must set "private": false for publishing`);
    if (!pkg.exports || typeof pkg.exports !== "object")
      errors.push(`${name} missing "exports" field`);
    if (!Array.isArray(pkg.files) || !pkg.files.includes("dist"))
      errors.push(`${name} must include "dist" in "files"`);
    if (!pkg.license) errors.push(`${name} missing "license" field`);
    if (pkg.publishConfig?.access !== "public")
      errors.push(`${name} must set publishConfig.access to "public"`);
    if (!pkg.repository?.url || !pkg.homepage || !pkg.bugs?.url)
      errors.push(`${name} missing repository/homepage/bugs metadata`);
    for (const field of ["dependencies", "peerDependencies"]) {
      for (const [dep, range] of Object.entries(pkg[field] ?? {})) {
        if (PACKAGES.includes(dep) && range !== expected)
          errors.push(
            `${name} ${field} on ${dep}@${range}, expected ${expected}`,
          );
      }
    }
  }
  if (errors.length) {
    console.error(
      `[pack:all] package publish checks failed:\n  ${errors.join("\n  ")}`,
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
