// Source-level layering rules. Fails on undeclared edges, cycles, cross-package relative imports,
// and UI/3D libs leaking outside their layer. Complements the bundle-level check in vite.config.ts.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";

const ROOT = "packages";
// Allowed internal edges (layering: geometry < placement < model < interaction/core < renderer < engine).
const ALLOWED = {
  "venue-geometry": [],
  "venue-placement": ["venue-geometry"],
  "venue-model": ["venue-geometry", "venue-placement"],
  "venue-interaction": ["venue-geometry", "venue-placement"],
  "venue-core": ["venue-model", "venue-placement", "venue-interaction"],
  "venue-renderer": [
    "venue-model",
    "venue-core",
    "venue-geometry",
    "venue-interaction",
  ],
  "venue-engine": ["venue-core", "venue-geometry", "venue-model"],
  "venue-seating": ["@itagan/venue-engine"],
  "venue-three": ["@itagan/venue-engine"],
};
const EXTERNAL = { "pixi.js": ["venue-renderer"], three: ["venue-three"] };

const files = (d) =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") ? [p] : [];
  });
const errors = [];
const graph = {};
for (const pkg of Object.keys(ALLOWED)) {
  const src = join(ROOT, pkg, "src");
  graph[pkg] = new Set();
  for (const file of files(src)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(
      /(?:from|import)\s*\(?\s*["']([^"']+)["']/g,
    )) {
      const spec = m[1];
      if (spec.startsWith(".")) {
        const target = resolve(file, "..", spec);
        if (!target.startsWith(resolve(src) + sep))
          errors.push(`${file}: relative import escapes package: ${spec}`);
        continue;
      }
      const name = spec.startsWith("@")
        ? spec.split("/").slice(0, 2).join("/")
        : spec.split("/")[0];
      if (name.startsWith("@itagan/") && name !== "@itagan/venue-engine") {
        const dep = name.slice(8);
        graph[pkg].add(dep);
        if (!ALLOWED[pkg].includes(dep))
          errors.push(`${file}: ${pkg} must not import ${dep}`);
      } else if (name === "@itagan/venue-engine") {
        if (!ALLOWED[pkg].includes(name))
          errors.push(`${file}: ${pkg} must not import ${name}`);
      } else if (EXTERNAL[name] && !EXTERNAL[name].includes(pkg)) {
        errors.push(`${file}: ${name} is not allowed in ${pkg}`);
      } else if (/^(vue|react|element-plus|vant)(\/|$)/.test(name)) {
        errors.push(`${file}: UI framework import ${name}`);
      }
    }
  }
  // package.json must declare what the source uses. venue-engine is the publish bundle: internals are inlined by vite.
  if (pkg === "venue-engine") continue;
  const json = JSON.parse(
    readFileSync(join(ROOT, pkg, "package.json"), "utf8"),
  );
  const declared = new Set(
    Object.keys({ ...json.dependencies, ...json.peerDependencies }).map((n) =>
      n.replace("@itagan/", ""),
    ),
  );
  for (const dep of graph[pkg])
    if (!declared.has(dep))
      errors.push(`${pkg}/package.json does not declare dependency ${dep}`);
}
// Cycle detection.
const state = {};
const visit = (n, path) => {
  if (state[n] === 2) return;
  if (state[n] === 1) return errors.push("cycle: " + [...path, n].join(" -> "));
  state[n] = 1;
  for (const d of graph[n] ?? []) visit(d, [...path, n]);
  state[n] = 2;
};
Object.keys(graph).forEach((n) => visit(n, []));
assert.deepEqual(errors, [], "boundary violations:\n" + errors.join("\n"));
console.log(
  "package-boundaries ok:",
  Object.entries(graph)
    .map(([k, v]) => `${k}→[${[...v]}]`)
    .join(" "),
);
