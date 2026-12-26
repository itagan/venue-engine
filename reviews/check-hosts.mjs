// SDK-side only. Run from venue-engine with the local package directory as argv[2].
// All generated files, installs and host build outputs live in temporary copies.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const pack = resolve(process.argv[2]);
const root = mkdtempSync(join(tmpdir(), "venue-hosts-"));
const read = (file) => readFileSync(file, "utf8");
const manifest = JSON.parse(read(join(pack, "manifest.json")));
assert.equal(manifest.dirty, false);
assert.equal(manifest.packages.length, 3);
console.log(root, manifest.commit);
for (const pkg of manifest.packages) {
  assert.equal(
    "sha512-" +
      createHash("sha512")
        .update(readFileSync(join(pack, pkg.filename)))
        .digest("base64"),
    pkg.integrity,
  );
}
for (const repo of ["easy-events", "smart-seating-platform"]) {
  const from = resolve("..", repo),
    to = join(root, repo);
  mkdirSync(to);
  const rev = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: from,
    encoding: "utf8",
  }).trim();
  console.log(repo, rev);
  const archive = join(root, repo + ".tar");
  execFileSync("git", ["archive", "-o", archive, rev], { cwd: from });
  execFileSync("tar", ["-xf", archive, "-C", to]);
}
const failures = [];
for (const [sub, checks] of [
  [
    "easy-events",
    ["typecheck", "test:core", "test:scenarios", "build:pc", "build:h5"],
  ],
  ["smart-seating-platform/apps/admin-web", ["check", "test", "build"]],
  ["smart-seating-platform/apps/h5-web", ["check", "test", "build"]],
]) {
  const cwd = join(root, sub);
  const run = (cmd, args) => execFileSync(cmd, args, { cwd, stdio: "inherit" });
  run("npm", [
    "ci",
    "--ignore-scripts",
    "--offline",
    "--no-audit",
    "--no-fund",
  ]);
  const probe = join(cwd, "sdk-probe.mts");
  if (sub === "easy-events") {
    writeFileSync(
      probe,
      `
import {venueTemplates,createVenueTemplate} from "./apps/scenarios/templates.ts";
import {inventory} from "./apps/pc/src/tickets/sales.ts";
import {readPlan} from "@itagan/venue-engine";
import {existsSync,writeFileSync,readFileSync} from "node:fs";
if(!existsSync("input.json"))writeFileSync("input.json",JSON.stringify(venueTemplates.map(createVenueTemplate)));
const rows=JSON.parse(readFileSync("input.json","utf8")).map(input=>{
const {plan,document}=readPlan(input);
return {document,places:inventory(plan)};
});
writeFileSync("result.json",JSON.stringify(rows));
`,
    );
  } else if (sub.endsWith("admin-web")) {
    const fixture = read(join(cwd, "tests/meeting-sdk-bridge.test.ts"));
    writeFileSync(
      probe,
      `
import {viewToVenueDocument} from "./src/venue/meeting-sdk-bridge.ts";
import {writeFileSync} from "node:fs";
${fixture.slice(fixture.indexOf("const sampleView:"), fixture.indexOf("describe("))}
const {document,seatStates}=viewToVenueDocument(sampleView,{occupiedSeats:["s-1"]});
writeFileSync("result.json",JSON.stringify([{document,states:[...seatStates]}]));
`,
    );
  }
  function snapshot() {
    if (!existsSync(probe)) return;
    run(resolve("node_modules/.bin/tsx"), [probe]);
    const result = JSON.parse(read(join(cwd, "result.json")));
    const seats = result.reduce((sum, r) => sum + r.document.seats.length, 0);
    assert.ok(seats > 0);
    console.log("snapshot", sub, result.length, seats);
    return result;
  }
  const original = snapshot();
  for (const pkg of manifest.packages) {
    const dir = join(cwd, "node_modules", pkg.name);
    if (!existsSync(dir)) continue;
    assert.equal(JSON.parse(read(join(dir, "package.json"))).version, "0.30.0");
    renameSync(dir, dir + "-baseline");
    mkdirSync(dir);
    run("tar", [
      "-xf",
      join(pack, pkg.filename),
      "-C",
      dir,
      "--strip-components=1",
    ]);
    assert.equal(
      JSON.parse(read(join(dir, "package.json"))).version,
      pkg.version,
    );
  }
  assert.deepEqual(snapshot(), original);
  for (const check of checks) {
    try {
      run("npm", ["run", check]);
      console.log("PASS", sub, check);
    } catch {
      failures.push([sub, check]);
      console.log("FAIL", sub, check);
    }
  }
}
assert.deepEqual(failures, []);
