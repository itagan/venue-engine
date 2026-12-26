import { defineConfig, transformWithEsbuild } from "vite";

const CHECKED_ENTRIES = [
  "space",
  "routing",
  "scene",
  "objects",
  "index",
  "core",
  "interaction",
  "geometry",
  "layout",
  "viewer",
  "profiles",
] as const;

const NO_CORE_OR_PLACEMENT = [
  "space",
  "routing",
  "scene",
  "objects",
  "geometry",
  "interaction",
  "viewer",
  "profiles",
];

const EDITOR_ONLY_RE =
  /\/venue-core\/src\/editor\.ts|\/venue-interaction\/src\/editor(-hit|-drag)?\.ts$/;
const RENDERER_RE = /pixi|venue-renderer/;
const CORE_PLACEMENT_DOC_RE =
  /venue-placement|venue-core|venue-model\/src\/(document|index)\.ts/;
const SPACE_ALLOWED_RE =
  /\/(venue-geometry\/src\/|venue-engine\/src\/(space|solid)\.ts$)/;

const BOUNDARY_RULES: {
  entries: readonly string[];
  forbid?: RegExp;
  allowOnly?: RegExp;
  reason: string;
}[] = [
  {
    entries: ["space"],
    allowOnly: SPACE_ALLOWED_RE,
    reason: "must remain independent",
  },
  {
    entries: CHECKED_ENTRIES.filter((n) => n !== "core"),
    forbid: EDITOR_ONLY_RE,
    reason: "should not load editor internals",
  },
  {
    entries: CHECKED_ENTRIES.filter(
      (n) => n !== "objects" && n !== "viewer" && n !== "profiles",
    ),
    forbid: RENDERER_RE,
    reason: "should not load Pixi or renderer modules",
  },
  {
    entries: NO_CORE_OR_PLACEMENT,
    forbid: CORE_PLACEMENT_DOC_RE,
    reason: "should not load placement, core, or document builder modules",
  },
  {
    entries: ["layout"],
    forbid: /venue-model|venue-core/,
    reason: "should not load model or core modules",
  },
];

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: "src/index.ts",
        space: "src/space.ts",
        routing: "src/routing.ts",
        scene: "src/scene.ts",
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
                minifySyntax: true,
                target: "es2020",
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
            for (const name of CHECKED_ENTRIES) {
              const rules = BOUNDARY_RULES.filter((r) =>
                r.entries.includes(name),
              );
              const seen = new Set<string>();
              const check = (file: string) => {
                if (seen.has(file)) return;
                seen.add(file);
                const chunk = bundle[file];
                if (!chunk || chunk.type !== "chunk") return;
                for (const id of Object.keys(chunk.modules)) {
                  const normalized = id.replaceAll("\\", "/");
                  for (const rule of rules) {
                    if (rule.allowOnly && !rule.allowOnly.test(normalized))
                      this.error(`${name} ${rule.reason}: ${id}`);
                    if (rule.forbid && rule.forbid.test(id))
                      this.error(`${name} ${rule.reason}: ${id}`);
                  }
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
