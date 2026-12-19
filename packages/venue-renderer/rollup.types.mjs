import { dts } from "rollup-plugin-dts";
export default {
  input: "packages/venue-renderer/src/sdk.ts",
  output: {
    file: "packages/venue-renderer/dist/venue-editor.d.mts",
    format: "es",
  },
  plugins: [
    dts({
      compilerOptions: {
        strict: true,
        baseUrl: process.cwd(),
        paths: {
          "@ep/venue-interaction/editor": [
            "packages/venue-interaction/src/editor.ts",
          ],
          "@ep/*": ["packages/*/src/index.ts"],
        },
      },
    }),
  ],
};
