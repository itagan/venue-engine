// Run from the repository root. Never mutate workspace versions or overwrite a prior build.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const revision = git("rev-parse", "HEAD");
if (
  git(
    "status",
    "--porcelain",
    "--",
    "packages",
    "package-lock.json",
    "package.json",
  )
)
  throw Error("Commit SDK changes before packing a revision.");
const base = JSON.parse(
  readFileSync("packages/venue-engine/package.json"),
).version.split("-")[0];
const version = base + "-audit.g" + revision.slice(0, 10);
const dest = resolve("../.sdk-local", version);
const stage = mkdtempSync(join(tmpdir(), "venue-local-"));
const files = {};
try {
  execFileSync("npm", ["run", "build"], { stdio: "inherit" });
  for (const name of ["venue-engine", "venue-three", "venue-seating"]) {
    const root = join("packages", name);
    const pkg = JSON.parse(readFileSync(join(root, "package.json")));
    pkg.version = version;
    pkg.private = true;
    if (pkg.peerDependencies?.["@itagan/venue-engine"])
      pkg.peerDependencies["@itagan/venue-engine"] = version;
    const cwd = join(stage, name);
    mkdirSync(cwd);
    cpSync(join(root, "dist"), join(cwd, "dist"), { recursive: true });
    writeFileSync(join(cwd, "package.json"), JSON.stringify(pkg, null, 2));
    const file = execFileSync("npm", ["pack", "--silent", "--ignore-scripts"], {
      cwd,
      encoding: "utf8",
    }).trim();
    const path = join(cwd, file);
    files[file] = createHash("sha256").update(readFileSync(path)).digest("hex");
    cpSync(path, join(stage, file));
  }
  mkdirSync(resolve("../.sdk-local"), { recursive: true });
  mkdirSync(dest);
  for (const file of Object.keys(files))
    cpSync(join(stage, file), join(dest, file));
  writeFileSync(
    join(dest, "manifest.json"),
    JSON.stringify({ revision, version, files }, null, 2),
  );
  console.log(dest);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
