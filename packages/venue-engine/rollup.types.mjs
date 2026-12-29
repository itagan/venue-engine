import { dts } from "rollup-plugin-dts";
export default Object.entries({
  index: "src/index.ts",
  space: "src/space.ts",
  routing: "src/routing.ts",
  scene: "src/scene.ts",
  core: "src/core.ts",
  interaction: "../venue-interaction/src/index.ts",
  geometry: "../venue-geometry/src/index.ts",
  layout: "../venue-placement/src/index.ts",
  objects: "../venue-renderer/src/objects.ts",
  editor: "../venue-renderer/src/sdk.ts",
  viewer: "../venue-renderer/src/viewer.ts",
        profiles: "../venue-renderer/src/profiles.ts",
}).map(([entry, input]) => ({
  input,
  output: { file: "dist/" + entry + ".d.ts", format: "es" },
  plugins: [
    dts({
      compilerOptions: {
        strict: true,
        baseUrl: process.cwd(),
        paths: {
          "@itagan/venue-geometry/rows": ["../venue-geometry/src/rows.ts"],
          "@itagan/venue-interaction/editor": [
            "../venue-interaction/src/editor.ts",
          ],
          "@itagan/venue-model/diff": ["../venue-model/src/diff.ts"],
          "@itagan/venue-model/markers": ["../venue-model/src/markers.ts"],
          "@itagan/venue-model/parametric": ["../venue-model/src/parametric.ts"],
          "@itagan/venue-model/viewer": ["../venue-model/src/viewer.ts"],
          "@itagan/venue-model/seat-annotations": ["../venue-model/src/seat-annotations.ts"],
          "@itagan/venue-model/seat-state": ["../venue-model/src/seat-state.ts"],
          "@itagan/venue-model/scene-sync": ["../venue-model/src/scene-sync.ts"],
          "@itagan/*": ["../*/src/index.ts"],
        },
      },
    }),
  ],
}));
