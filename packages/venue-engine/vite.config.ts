import { minify } from "terser";
import { defineConfig, transformWithEsbuild } from "vite";

const CHECKED_ENTRIES = [
  "space",
  "routing",
  "scene",
  "objects",
  "index",
  "core",
  "editor",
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
  /venue-placement|venue-core|venue-model\/src\/(document|projection|incremental|index)\.ts/;
const SPACE_ALLOWED_RE =
  /\/(venue-geometry\/src\/|venue-engine\/src\/(space|solid)\.ts$)/;

const BOUNDARY_RULES: {
  entries: readonly string[];
  forbid?: RegExp;
  allowOnly?: RegExp;
  reason: string;
}[] = [
  {
    entries: ["editor", "objects"],
    forbid: /\/venue-renderer\/src\/(upload|overview-patch)\.ts$/,
    reason: "should not load viewer-only overview tile patching",
  },
  {
    entries: CHECKED_ENTRIES.filter((name) => name !== "index"),
    forbid: /\/venue-model\/src\/incremental\.ts$/,
    reason: "should not load incremental document synchronization",
  },
  {
    entries: CHECKED_ENTRIES.filter((name) => name !== "geometry"),
    forbid: /\/venue-geometry\/src\/(alignment|minimap|underlay|viewport)\.ts$/,
    reason: "should not load standalone geometry tools",
  },
  {
    entries: ["space"],
    allowOnly: SPACE_ALLOWED_RE,
    reason: "must remain independent",
  },
  {
    entries: CHECKED_ENTRIES.filter((n) => n !== "core" && n !== "editor"),
    forbid: EDITOR_ONLY_RE,
    reason: "should not load editor internals",
  },
  {
    entries: CHECKED_ENTRIES.filter(
      (n) =>
        n !== "editor" && n !== "objects" && n !== "viewer" && n !== "profiles",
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
    // Skip Vite's separate output transform. The renderChunk hook below
    // targets ES2020 once and keeps Rollup's direct re-exports intact.
    target: "esnext",
    minify: false,
    lib: {
      entry: {
        index: "src/index.ts",
        space: "src/space.ts",
        routing: "src/routing.ts",
        scene: "src/scene.ts",
        core: "src/core.ts",
        interaction: "../venue-interaction/src/index.ts",
        geometry: "src/geometry.ts",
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
      // Direct ESM consumers should not fetch the entire geometry entry for
      // a coordinate transform. Group small shared modules to limit requests.
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(path) {
          const id = path.replaceAll("\\", "/");
          // Group small, framework-independent model fields shared by the editors.
          if (
            /\/venue-model\/src\/(kinds|features|seat-annotations|plain-data)\.ts$/.test(
              id,
            )
          )
            return "fields";
          if (/\/venue-geometry\/src\/(index|fit|hit|grid)\.ts$/.test(id))
            return "geometry-base";
          // Keep layout generation and drafting out of the read-only viewer.
          if (
            /\/venue-geometry\/src\/(ellipse|path|rotation|measure|ruler)\.ts$/.test(
              id,
            )
          )
            return "geometry-tools";
          if (/\/venue-geometry\/src\/(errors|spatial-index)\.ts$/.test(id))
            return "spatial-index";
        },
      },
      external: ["pixi.js"],
      plugins: [
        {
          // Compact before hashing. Rollup already emits ESM, so leave format
          // unset to avoid rewriting re-exports into import/export pairs.
          name: "compact-sdk-esm",
          renderChunk: {
            order: "post",
            async handler(code, chunk) {
              const result = await transformWithEsbuild(code, chunk.fileName, {
                minifyWhitespace: true,
                minifyIdentifiers: true,
                minifySyntax: true,
                target: "es2020",
                treeShaking: false,
                legalComments: "inline",
              });
              // Skip tiny entry shims before the final ESM compression pass. Keep public property names intact.
              if (result.code.length < 1000) return result;
              const compact = await minify(result.code, {
                module: true,
                ecma: 2020,
                compress: { passes: 3, hoist_funs: true },
              });
              return compact.code ?? result.code;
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
                    if (rule.forbid && rule.forbid.test(normalized))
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
