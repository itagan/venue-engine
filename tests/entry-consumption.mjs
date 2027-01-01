// Measure tree-shaken, single-symbol usage separately from transitive entry budgets.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { buildSync } from "esbuild";
const root = resolve(process.env.VENUE_PROJECT ?? ".");
// Also measure typical combinations in one graph, so shared bytes count once.
for (const [entry, symbol, extra = ""] of [
  ["engine", "toVenueDocument"],
  ["engine/viewer", "createPixiViewer"],
  ["engine/profiles", "createSceneViewer"],
  ["engine/editor", "createScene"],
  ["engine/core", "createEditor"],
  ["engine/geometry", "world"],
  [
    "engine/profiles",
    "createSceneViewer",
    'export {VenueEditor} from "@itagan/venue-engine/editor"',
  ],
  [
    "engine/profiles",
    "createSceneViewer",
    'export {getSeatPitchStats} from "@itagan/venue-engine"',
  ],
  ["three", "mountThreeVenue"],
  ...process.argv.slice(2).map((symbol) => ["engine", symbol]),
]) {
  const { outputFiles, metafile } = buildSync({
    stdin: {
      resolveDir: root,
      contents:
        "export {" + symbol + '} from "@itagan/venue-' + entry + '";' + extra,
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
  if (entry === "engine/profiles") assert.deepEqual(imports, ["pixi.js"]);
  if (entry === "engine/viewer")
    assert.ok(
      !Object.keys(metafile.inputs).some((x) => x.includes("/dist/editor")),
    );
  console.log(
    JSON.stringify({
      entry,
      symbol,
      extra: extra || undefined,
      gzip: gzipSync(outputFiles[0].contents).length,
      imports,
    }),
  );
}
// Deliberately bundle peers to detect accidental runtime imports.
const tween = buildSync({
  stdin: {
    contents: 'export {stepCameraTween3D} from "@itagan/venue-three"',
    resolveDir: root,
  },
  bundle: true,
  write: false,
  format: "esm",
  minify: true,
  metafile: true,
  target: "es2022",
});
const output = Object.values(tween.metafile.outputs)[0];
for (const [file, input] of Object.entries(output.inputs))
  if (file.includes("/three/")) assert.equal(input.bytesInOutput, 0);
assert.deepEqual(output.imports, []);
const gzip = gzipSync(tween.outputFiles[0].contents).length;
assert.ok(gzip < 1024);
console.log(
  JSON.stringify({
    entry: "three",
    symbol: "stepCameraTween3D",
    gzip,
    imports: [],
  }),
);
