import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/vitest/**/*.test.ts"],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts"],
      exclude: ["**/*.d.ts", "**/index.ts"],
      reporter: ["text", "html"],
      thresholds: {
        "packages/venue-core/src/stands.ts": { lines: 95, functions: 100 },
        "packages/venue-engine/src/session.ts": { lines: 70, functions: 90 },
        "packages/venue-engine/src/space.ts": { lines: 80, functions: 100 },
        "packages/venue-engine/src/yield.ts": { lines: 95, functions: 100 },
        "packages/venue-geometry/src/errors.ts": { lines: 95, functions: 100 },
        "packages/venue-renderer/src/viewer-labels.ts": {
          lines: 80,
          functions: 100,
        },
      },
    },
  },
});
