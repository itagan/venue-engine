// Guards architecture docs against drift: version strings and entry points must match package.json.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const pkg = JSON.parse(
  readFileSync("packages/venue-engine/package.json", "utf8"),
);
const v = pkg.version;
const stale = [];
for (const f of [
  "README.md",
  "docs/guide/roadmap.md",
  "docs/changelog.md",
  "docs/guide/architecture.md",
  "docs/guide/api.md",
  "docs/guide/getting-started.md",
  "docs/index.md",
  "docs/guide/troubleshooting.md",
]) {
  const text = readFileSync(f, "utf8");
  if (f !== "docs/guide/troubleshooting.md" && !text.includes(v))
    stale.push(`${f}: missing current version ${v}`);
  if (/尚未创建/.test(text) && existsSync("packages/venue-engine/src/space.ts"))
    stale.push(`${f}: claims space.ts missing`);
}
const api = readFileSync("docs/guide/api.md", "utf8");
const arch = readFileSync("docs/guide/architecture.md", "utf8");
function checkEntry(name) {
  if (!api.includes("| `" + name + "` | ["))
    stale.push(`api.md missing entry link for ${name}`);
}
for (const key of Object.keys(pkg.exports)) {
  checkEntry(pkg.name + key.slice(1));
  if (key === ".") continue;
  if (!arch.includes("`" + key + "`"))
    stale.push(`architecture.md does not mention export ${key}`);
}
for (const dir of ["venue-seating", "venue-three"]) {
  const peerPkg = JSON.parse(
    readFileSync(`packages/${dir}/package.json`, "utf8"),
  );
  checkEntry(peerPkg.name);
  if (peerPkg.version !== v)
    stale.push(`${dir}: version ${peerPkg.version} !== ${v}`);
  if (peerPkg.peerDependencies?.["@itagan/venue-engine"] !== v)
    stale.push(
      `${dir}: peerDependencies.@itagan/venue-engine ${peerPkg.peerDependencies?.["@itagan/venue-engine"]} !== ${v}`,
    );
}
assert.deepEqual(stale, [], "docs drift:\n" + stale.join("\n"));
console.log("docs-facts ok", v);
