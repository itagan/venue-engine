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
for (const [key, entry] of Object.entries(pkg.exports)) {
  if (key === ".") continue;
  const arch = readFileSync("docs/guide/architecture.md", "utf8");
  if (!arch.includes("`" + key + "`"))
    stale.push(`architecture.md does not mention export ${key}`);
}
assert.deepEqual(stale, [], "docs drift:\n" + stale.join("\n"));
console.log("docs-facts ok", v);
