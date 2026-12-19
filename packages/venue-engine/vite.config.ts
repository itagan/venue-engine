import { defineConfig } from "vite";
export default defineConfig({
  build: {
    lib: {
      entry: {
        index: "src/index.ts",
        core: "src/core.ts",
        interaction: "../venue-interaction/src/index.ts",
        geometry: "../venue-geometry/src/index.ts",
        layout: "../venue-placement/src/index.ts",
        objects: "../venue-renderer/src/objects.ts",
        editor: "../venue-renderer/src/sdk.ts",
        viewer: "../venue-renderer/src/viewer.ts",
      },
      formats: ["es"],
      fileName: (_format, entry) => entry + ".js",
    },
    rollupOptions: {
      external: ["pixi.js"],
      plugins: [
        {
          name: "check-entry-boundaries",
          moduleParsed({ id }) {
            const normalized = id.replaceAll("\\", "/");
            if (
              normalized.includes("/apps/") ||
              normalized.includes("/@ep/scenarios/") ||
              /\/node_modules\/(vue|react|element-plus|vant)\//.test(normalized)
            )
              this.error("SDK cannot import application or UI framework modules: " + id);
          },
          generateBundle(_, bundle) {
            for (const name of [
              "objects",
              "index",
              "core",
              "interaction",
              "geometry",
              "layout",
              "viewer",
            ]) {
              const seen = new Set<string>();
              const check = (file: string) => {
                if (seen.has(file)) return;
                seen.add(file);
                const chunk = bundle[file];
                if (!chunk || chunk.type !== "chunk") return;
                for (const id of Object.keys(chunk.modules)) {
                  if (
                    (name !== "core" &&
                      (id.includes("/venue-core/src/editor.ts") ||
                        id.includes("/venue-interaction/src/editor.ts"))) ||
                    (name !== "objects" &&
                      name !== "viewer" &&
                      /pixi|venue-renderer/.test(id)) ||
                    ([
                      "objects",
                      "geometry",
                      "interaction",
                      "viewer",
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
