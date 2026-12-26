// SDK-side only. Run from venue-engine with the local package directory as argv[2].
// All generated files, installs and host build outputs live in temporary copies.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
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
  const lock = JSON.parse(read(join(cwd, "package-lock.json"))).packages;
  const baseline = new Map();
  for (const { name } of manifest.packages) {
    const meta = lock["node_modules/" + name];
    if (!meta) continue;
    baseline.set(name, meta.version);
    const file = meta.resolved?.match(
      /^file:\.\.\/(\.sdk-local\/[\w.-]+\/itagan-venue-[\w.-]+\.tgz)$/,
    )?.[1];
    if (file) {
      mkdirSync(join(root, file, ".."), { recursive: true });
      copyFileSync(resolve("..", file), join(root, file));
    }
  }
  assert.ok(baseline.has("@itagan/venue-engine"));
  console.log("baseline", sub, Object.fromEntries(baseline));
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
const expanded=structuredClone(sampleView);
expanded.objects=Array.from({length:16},(_,i)=>{
  const item=structuredClone(sampleView.objects[0]);
  item.businessId=item.entityId="table-"+i;
  const e=item.entity;
  e.x=3+(i%4)*4;
  e.z=1.5+Math.floor(i/4)*3;
  e.rotationY=i*Math.PI/8;
  e.seats=Array.from({length:8},(_,j)=>({
    ...e.seats[0],seatId:"s-"+(i*8+j),anchorId:"a-"+(i*8+j),slot:"A"+j,
    code:String(j+1),x:Math.cos(j*Math.PI/4),z:Math.sin(j*Math.PI/4),locked:j===2
  }));
  return item;
});
expanded.objectCount=16;
expanded.seatCount=128;
const rows=[sampleView,expanded].map(view=>{
  const {document,seatStates}=viewToVenueDocument(view,{occupiedSeats:["s-1"]});
  if(document.seats.length!==view.seatCount || seatStates.size!==view.seatCount)throw Error("meeting seat count changed");
  return {document,states:[...seatStates]};
});
writeFileSync("result.json",JSON.stringify(rows));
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
    if (!baseline.has(pkg.name)) continue;
    assert.equal(
      JSON.parse(read(join(dir, "package.json"))).version,
      baseline.get(pkg.name),
    );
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
  if (sub === "easy-events") run("node", ["apps/h5/tests/bench.mjs"]);
  for (const check of checks) {
    try {
      run("npm", ["run", check]);
      console.log("PASS", sub, check);
    } catch {
      failures.push([sub, check]);
      console.log("FAIL", sub, check);
    }
  }
  for (const pkg of manifest.packages) {
    const dir = join(cwd, "node_modules", pkg.name);
    if (!existsSync(dir + "-baseline")) continue;
    renameSync(dir, dir + "-candidate");
    renameSync(dir + "-baseline", dir);
    assert.equal(
      JSON.parse(read(join(dir, "package.json"))).version,
      baseline.get(pkg.name),
    );
  }
  assert.deepEqual(snapshot(), original);
  console.log("PASS", sub, "rollback");
}
assert.deepEqual(failures, []);
