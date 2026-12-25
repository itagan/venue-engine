import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Generate Vite / Rollup `resolve.alias` entries dynamically from the local
 * `venue-engine` monorepo `package.json#exports` so downstream hosts do not
 * need to manually maintain every subpath when linking local builds.
 *
 * @param repoRoot Path to the local `venue-engine` repository root.
 * @returns Array of `{ find, replacement }` alias entries (subpaths before root).
 */
export function createLocalVenueAliases(repoRoot) {
  const root = resolve(repoRoot);
  const packages = [
    "packages/venue-engine",
    "packages/venue-seating",
    "packages/venue-three",
  ];
  const entries = [];
  for (const relDir of packages) {
    const pkgDir = resolve(root, relDir);
    const pkg = JSON.parse(
      readFileSync(resolve(pkgDir, "package.json"), "utf8"),
    );
    const exportsField = pkg.exports ?? {};
    const keys = Object.keys(exportsField).sort((a, b) => {
      if (a === ".") return 1;
      if (b === ".") return -1;
      return b.length - a.length;
    });
    for (const key of keys) {
      const target = exportsField[key];
      const importPath = typeof target === "string" ? target : target?.import;
      if (!importPath) continue;
      const find = key === "." ? pkg.name : `${pkg.name}/${key.slice(2)}`;
      entries.push({
        find,
        replacement: resolve(pkgDir, importPath),
      });
    }
  }
  return entries;
}
