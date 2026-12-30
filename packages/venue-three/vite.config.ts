import { defineConfig } from "vite";

// Ship one ESM entry. The host supplies both peers, including Three addons.
export default defineConfig({
  build: {
    target: "es2022",
    lib: { entry: "src/index.ts", formats: ["es"], fileName: () => "index.js" },
    rollupOptions: {
      external: [/^three(?:\/|$)/, /^@itagan\/venue-engine(?:\/|$)/],
    },
  },
});
