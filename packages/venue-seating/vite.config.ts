import { defineConfig } from "vite";

// Ship one ESM entry while keeping emitted declaration files intact.
export default defineConfig({
  build: {
    target: "es2022",
    lib: { entry: "src/index.ts", formats: ["es"], fileName: () => "index.js" },
    rollupOptions: {
      external: [/^@itagan\/venue-engine(?:\/|$)/],
    },
  },
});
