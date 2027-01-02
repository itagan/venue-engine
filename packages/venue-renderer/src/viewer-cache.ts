import { createViewerRecovery } from "./viewer-recovery";
import { BitmapText } from "pixi.js";
import { DEFAULT_FONT_FAMILY } from "./theme";
import type { Application, Container } from "pixi.js";
import { world } from "@itagan/venue-geometry";
import { createLayer } from "./layer";
import { cacheLimits, cacheUsage, type CacheBudget } from "./cache-budget";
import { createPatchableOverview } from "./overview-patch";
import type { createViewerSpace } from "./viewer-space";
import type { DrawShape, Palette } from "./shape";
import type { ViewerTheme } from "./theme";
import type { CameraContainer } from "./camera";

/** Own GPU-backed layers, atlas patch limits and visible-region invalidation together. */
export function createViewerCache(
  app: Application,
  layer: Container,
  space: ReturnType<typeof createViewerSpace>,
  compact: boolean,
  overscan: number,
  onPaint?: Parameters<typeof createLayer>[1],
  budget?: CacheBudget,
  format?: import("./text").TextFormatter,
  report?: (error: unknown) => void,
) {
  const { drawIndices, drawFloors } = space;
  const limits = cacheLimits(compact, budget);
  const painted = createLayer(
    layer,
    onPaint,
    compact,
    undefined,
    limits.rowBytes,
    true,
    format,
    report,
    overscan,
    createViewerRecovery(),
  );
  const overview = createPatchableOverview(
    Math.sqrt(limits.overviewBytes / 4),
    compact,
    limits.stampBytes / 4,
  );
  let warmPass = 0;
  let lastDrawKey = "";
  let visibleCache:
    { key: string; blocks: DrawShape[]; members?: Set<DrawShape> } | undefined;
  const excluded = new Set<string>();
  let atlasFloor: string | undefined;
  const atlasChanges = new Map<string, { x: number; y: number }>();
  function invalidateAtlas() {
    atlasFloor = undefined;
    atlasChanges.clear();
    overview.invalidate();
  }
  // Quantize like the layer overscan. Keep an extra margin for labels.
  function visibleBlocks(
    floor: string,
    camera: CameraContainer,
    key: string,
    margin = 0,
  ) {
    const index = drawIndices.get(floor);
    if (!index) return drawFloors.get(floor)!;
    const scale = camera.scale.x;
    const edge = (px: number) => (Math.floor(px / overscan) * overscan) / scale;
    if (visibleCache?.key === key) return visibleCache.blocks;
    const pad = 40 + margin;
    const blocks = index.queryRect({
      minX: edge(-camera.x) - overscan / scale - pad,
      minY: edge(-camera.y) - overscan / scale - pad,
      maxX: edge(app.screen.width - camera.x) + (2 * overscan) / scale + pad,
      maxY: edge(app.screen.height - camera.y) + (2 * overscan) / scale + pad,
    });
    visibleCache = { key, blocks };
    return blocks;
  }
  function refreshOverview(
    floor: string,
    shapes: DrawShape[],
    colors: Palette,
    theme: ViewerTheme,
    paletteVersion: number,
    themeVersion: number,
  ) {
    const index = drawIndices.get(floor);
    const version = `${paletteVersion}\0${themeVersion}\0${floor}`;
    if (
      atlasFloor === floor &&
      atlasChanges.size &&
      (!index ||
        !overview.patch(
          atlasChanges.values(),
          drawFloors.get(floor)!,
          index,
          app.renderer,
        ))
    )
      overview.invalidate();
    overview.draw(shapes, colors, excluded, version, theme);
    atlasFloor = floor;
    atlasChanges.clear();
  }
  function releaseOverview() {
    atlasFloor = undefined;
    atlasChanges.clear();
    overview.release();
  }
  function trimCaches(hidden: boolean) {
    if (!layer.visible || hidden) {
      painted.release();
      visibleCache = undefined;
    }
    if (!overview.sprite.visible || hidden) {
      releaseOverview();
    }
    lastDrawKey = "";
  }

  return {
    overview,
    painted,
    restoringDetail: false,
    prepareDigits(theme: ViewerTheme, floor: string) {
      if (warmPass >= 2 || format || theme.text?.seatNumber || theme.fontFamily)
        return;
      // On a separate overview frame prime the system fallback font for one
      // short non-ASCII legend. Never scan the venue or retain text/bitmaps.
      if (++warmPass === 2) {
        if (!limits.rowBytes || theme.text?.autoRow) return;
        const blocks = drawFloors.get(floor)!;
        for (let i = 0; i < Math.min(4, blocks.length); i++) {
          const { b, list, chunk } = blocks[i];
          if (!chunk || b.kind !== "rows" || !b.showRowLabels) continue;
          for (let j = 0; j < Math.min(16, list.length); j++) {
            const s = list[j],
              t = s.autoRow;
            if (
              !s.skipRowLabel &&
              t &&
              t.length <= 24 &&
              /[\u0080-\uffff]/.test(t)
            ) {
              const canvas = document.createElement("canvas");
              canvas.width = canvas.height = 1;
              const ctx = canvas.getContext("2d");
              if (ctx) {
                ctx.font = `500 10px ${DEFAULT_FONT_FAMILY}`;
                ctx.measureText(t);
              }
              return;
            }
          }
        }
        return;
      }
      // Populate the shared numeric atlas while the overview is still visible.
      // No scene node or additional ticker survives this measurement.
      const probe = new BitmapText({
        text: "0123456789",
        style: {
          fontFamily: DEFAULT_FONT_FAMILY,
          fontSize: 8,
          fontWeight: "500",
        },
      });
      try {
        probe.getLocalBounds();
      } finally {
        probe.destroy();
      }
    },
    limits,
    usage: () => cacheUsage(limits, overview, painted),
    releaseOverview,
    visibleBlocks,
    refreshOverview,
    invalidateAtlas,
    trimCaches,
    get lastDrawKey() {
      return lastDrawKey;
    },
    set lastDrawKey(value: string) {
      lastDrawKey = value;
    },
    get visible() {
      if (!visibleCache) return;
      return (visibleCache.members ??= new Set(visibleCache.blocks));
    },
    dropVisible() {
      visibleCache = undefined;
    },
    releaseDetail() {
      painted.release();
      visibleCache = undefined;
    },
    reset() {
      this.restoringDetail = false;
      releaseOverview();
      painted.release();
      visibleCache = undefined;
      lastDrawKey = "";
    },
    changed(
      floor: string,
      id: string,
      shape: DrawShape,
      target: DrawShape["b"] | DrawShape["list"][number],
    ) {
      // Geometry is immutable for a viewer. Retain one patch position per
      // seat even when a burst reaches the atlas invalidation threshold.
      if (atlasFloor === floor && !atlasChanges.has(id)) {
        if (
          target === shape.b ||
          atlasChanges.size >= (overview.sprite.visible ? 256 : 2048)
        )
          invalidateAtlas();
        else atlasChanges.set(id, world(shape.b, target));
      }
    },
    destroy() {
      painted.clear();
      overview.destroy();
      atlasChanges.clear();
      visibleCache = undefined;
    },
  };
}
