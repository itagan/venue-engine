import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  build: {
    lib: {
      entry: "src/sdk.ts",
      formats: ["es"],
      fileName: () => "venue-editor.mjs",
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
