import { dts } from "rollup-plugin-dts";
export default Object.entries({
  index: "src/index.ts",
  space:"src/space.ts",
  scene: "src/scene.ts",
  seating: "src/seating.ts",
  core: "src/core.ts",
  interaction: "../venue-interaction/src/index.ts",
  geometry: "../venue-geometry/src/index.ts",
  layout: "../venue-placement/src/index.ts",
  objects: "../venue-renderer/src/objects.ts",
  editor: "../venue-renderer/src/sdk.ts",
  viewer: "../venue-renderer/src/viewer.ts",
}).map(([entry, input]) => ({
  input,
  output: { file: "dist/" + entry + ".d.ts", format: "es" },
  plugins: [
    dts({
      compilerOptions: {
        strict: true,
        baseUrl: process.cwd(),
        paths: {
          "@ep/venue-interaction/editor": [
            "../venue-interaction/src/editor.ts",
          ],
          "@ep/venue-model/viewer": ["../venue-model/src/viewer.ts"],
          "@ep/venue-model/seat-state": ["../venue-model/src/seat-state.ts"],
          "@ep/*": ["../*/src/index.ts"],
        },
      },
    }),
  ],
}));
