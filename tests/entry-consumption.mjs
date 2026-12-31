// Measure tree-shaken, single-symbol usage separately from transitive entry budgets.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { buildSync } from "esbuild";
const root = resolve(process.env.VENUE_PROJECT ?? ".");
for (const [entry, symbol] of [
  ["engine", "toVenueDocument"],
  ["engine/viewer", "createPixiViewer"],
  ["engine/profiles", "createSceneViewer"],
  ["engine/editor", "createScene"],
  ["engine/core", "createEditor"],
  ["engine/geometry", "world"],
  ["three", "mountThreeVenue"],
  ...process.argv.slice(2).map((symbol) => ["engine", symbol]),
]) {
  const { outputFiles, metafile } = buildSync({
    stdin: {
      resolveDir: root,
      contents: "export {" + symbol + '} from "@itagan/venue-' + entry + '"',
    },
    external: ["pixi.js", "three"],
    treeShaking: true,
    minify: true,
    bundle: true,
    format: "esm",
    target: "es2022",
    write: false,
    metafile: true,
    logLevel: "error",
  });
  const imports = [
    ...new Set(Object.values(metafile.outputs)[0].imports.map((i) => i.path)),
  ];
  if (["engine", "engine/core", "engine/geometry"].includes(entry))
    assert.deepEqual(imports, []);
  if (entry === "engine/viewer")
    assert.ok(
      !Object.keys(metafile.inputs).some((x) => x.includes("/dist/editor")),
    );
  console.log(
    JSON.stringify({
      entry,
      symbol,
      gzip: gzipSync(outputFiles[0].contents).length,
      imports,
    }),
  );
}
