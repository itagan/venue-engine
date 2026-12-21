import { defineConfig, transformWithEsbuild } from "vite";
export default defineConfig({
  build: {
    lib: {
      entry: {
        index: "src/index.ts",
        space: "src/space.ts",
        scene: "src/scene.ts",
        seating: "src/seating.ts",
        core: "src/core.ts",
        interaction: "../venue-interaction/src/index.ts",
        geometry: "../venue-geometry/src/index.ts",
        layout: "../venue-placement/src/index.ts",
        objects: "../venue-renderer/src/objects.ts",
        editor: "../venue-renderer/src/sdk.ts",
        viewer: "../venue-renderer/src/viewer.ts",
        profiles: "../venue-renderer/src/profiles.ts",
      },
      formats: ["es"],
      fileName: (_format, entry) => entry + ".js",
    },
    rollupOptions: {
      external: ["pixi.js"],
      plugins: [
        {
          // Compact the emitted ESM before Rollup hashes it. Keep Vite's syntax
          // target, public exports and legal notices. Consumer DCE is tested in sdk-pack.
          name: "compact-sdk-esm",
          renderChunk: {
            order: "post",
            async handler(code, chunk) {
              return transformWithEsbuild(code, chunk.fileName, {
                format: "esm",
                minifyWhitespace: true,
                treeShaking: false,
                legalComments: "inline",
              });
            },
          },
        },
        {
          name: "check-entry-boundaries",
          moduleParsed({ id }) {
            const normalized = id.replaceAll("\\", "/");
            if (
              normalized.includes("/apps/") ||
              normalized.includes("/@ep/scenarios/") ||
              /\/node_modules\/(vue|react|element-plus|vant)\//.test(normalized)
            )
              this.error(
                "SDK cannot import application or UI framework modules: " + id,
              );
          },
          generateBundle(_, bundle) {
            for (const name of [
              "space",
              "scene",
              "seating",
              "objects",
              "index",
              "core",
              "interaction",
              "geometry",
              "layout",
              "viewer",
              "profiles",
            ]) {
              const seen = new Set<string>();
              const check = (file: string) => {
                if (seen.has(file)) return;
                seen.add(file);
                const chunk = bundle[file];
                if (!chunk || chunk.type !== "chunk") return;
                for (const id of Object.keys(chunk.modules)) {
                  if (
                    name === "space" &&
                    !/\/(venue-geometry\/src\/|venue-engine\/src\/(space|solid)\.ts$)/.test(
                      id.replaceAll("\\", "/"),
                    )
                  )
                    this.error("space must remain independent: " + id);
                  if (
                    (name !== "core" &&
                      (id.includes("/venue-core/src/editor.ts") ||
                        /\/venue-interaction\/src\/editor(-hit|-drag)?\.ts$/.test(
                          id,
                        ))) ||
                    (name !== "objects" &&
                      name !== "viewer" &&
                      name !== "profiles" &&
                      /pixi|venue-renderer/.test(id)) ||
                    ([
                      "space",
                      "scene",
                      "seating",
                      "objects",
                      "geometry",
                      "interaction",
                      "viewer",
                      "profiles",
                    ].includes(name) &&
                      /venue-placement|venue-core|venue-model\/src\/(document|index)\.ts/.test(
                        id,
                      )) ||
                    (name === "layout" && /venue-model|venue-core/.test(id))
                  )
                    this.error(name + " should not load " + id);
                }
                for (const dep of [...chunk.imports, ...chunk.dynamicImports])
                  check(dep);
              };
              check(name + ".js");
            }
          },
        },
      ],
    },
  },
});
