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
        "packages/venue-engine/src/assembly.ts": { lines: 85, functions: 85 },
        "packages/venue-seating/src/backends.ts": { lines: 85 },
        "packages/venue-engine/src/routing.ts": { lines: 90, functions: 100 },
        "packages/venue-seating/src/rules.ts": { lines: 50, functions: 80 },
        "packages/venue-seating/src/seating.ts": { lines: 50, functions: 60 },
        "packages/venue-engine/src/session.ts": { lines: 70, functions: 90 },
        "packages/venue-engine/src/space.ts": { lines: 80, functions: 100 },
        "packages/venue-seating/src/yield.ts": { lines: 95, functions: 100 },
        "packages/venue-geometry/src/errors.ts": { lines: 95, functions: 100 },
        "packages/venue-geometry/src/hit.ts": { lines: 95, functions: 100 },
        "packages/venue-geometry/src/spatial-index.ts": {
          lines: 85,
          functions: 85,
        },
        "packages/venue-model/src/marker-index.ts": {
          lines: 90,
          functions: 100,
        },
        "packages/venue-model/src/spatial.ts": { lines: 85, functions: 100 },
        "packages/venue-placement/src/join.ts": { lines: 90, functions: 100 },
        "packages/venue-placement/src/numbering.ts": { lines: 60 },
        "packages/venue-seating/src/presets.ts": { lines: 95, functions: 100 },
        "packages/venue-renderer/src/viewer-labels.ts": {
          lines: 80,
          functions: 100,
        },
      },
    },
  },
});
