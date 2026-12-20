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
          "@itagan/venue-interaction/editor": [
            "packages/venue-interaction/src/editor.ts",
          ],
          "@itagan/*": ["packages/*/src/index.ts"],
        },
      },
    }),
  ],
};
