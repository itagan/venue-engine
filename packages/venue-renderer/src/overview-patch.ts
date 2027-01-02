import {
  createSpatialIndex,
  polygonPoints,
  world,
  type PointXY,
  type SpatialIndex,
} from "@itagan/venue-geometry";
import type { Renderer } from "pixi.js";
import {
  createOverview,
  overviewMarkerColor,
  paintOverviewEntries,
  type OverviewStamp,
} from "./overview";
import type { DrawShape } from "./shape";
import { BOUNDARY_MARGIN } from "./theme";
import { uploadTiles, type PixelRect } from "./upload";

/** Viewer-only overview atlas with bounded static stamps and incremental tile patching. */
export function createPatchableOverview(
  maxSide = 3072,
  compact = false,
  stampLimit = 1024 * 1024,
) {
  const stamps = new Map<DrawShape["b"], OverviewStamp>();
  let stampPixels = 0;
  let replay:
    | {
        patchRegion(
          ctx: CanvasRenderingContext2D,
          colors: Map<string, string>,
          rect: PixelRect,
        ): void;
        xy: Float64Array;
      }
    | undefined;

  function clearStamps() {
    for (const { canvas } of stamps.values()) canvas.width = canvas.height = 0;
    stamps.clear();
    stampPixels = 0;
  }

  const base = createOverview(
    maxSide,
    compact,
    (entries, x, y, k, colors, theme) => {
      if (!compact) return;
      const count = entries.reduce((n, e) => n + e.list.length, 0);
      if (count > 150000 || count < 2000) return;
      // Linked lists store one-based seat indices, with zero as the sentinel.
      const Links = count <= 65535 ? Uint16Array : Uint32Array;
      const seats: DrawShape["list"] = [],
        xy = new Float64Array(count * 2),
        next = new Links(count);
      const stride = Math.ceil(base.image.width / 4) + 8;
      const heads = new Links(stride * (Math.ceil(base.image.height / 4) + 8));
      const objects: {
        value: { before: number; shape: DrawShape };
        bounds: { minX: number; minY: number; maxX: number; maxY: number };
      }[] = [];
      for (const shape of entries) {
        const { b, list } = shape;
        if (
          (b.kind === "boundary" && theme?.boundaryStyle) ||
          b.kind === "stage" ||
          b.kind === "table" ||
          b.kind === "standing"
        ) {
          const extra = 3 / k + (b.kind === "boundary" ? BOUNDARY_MARGIN : 0);
          let radius = Math.hypot(b.w, b.h) / 2 + extra;
          for (const p of b.parts ?? [])
            radius = Math.max(
              radius,
              Math.hypot(p.x, p.y) + Math.hypot(p.w, p.h) / 2,
            );
          for (const p of polygonPoints(b) ?? [])
            radius = Math.max(radius, Math.hypot(p.x, p.y) + extra);
          const left = Math.floor((b.x - x - radius) * k),
            top = Math.floor((b.y - y - radius) * k);
          const side = Math.ceil(radius * 2 * k) + 2;
          if (stampPixels + side * side > stampLimit || stamps.size >= 512) {
            clearStamps();
            return;
          }
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = side;
          const target = canvas.getContext("2d", { willReadFrequently: true })!;
          target.setTransform(k, 0, 0, k, -x * k - left, -y * k - top);
          paintOverviewEntries(
            target,
            [{ ...shape, list: [] }],
            colors,
            k,
            theme,
          );
          stamps.set(b, { canvas, left, top });
          stampPixels += side * side;
          objects.push({
            value: { before: seats.length, shape: { ...shape, list: [] } },
            bounds: {
              minX: b.x - radius,
              minY: b.y - radius,
              maxX: b.x + radius,
              maxY: b.y + radius,
            },
          });
        }
        for (const seat of list) {
          const i = seats.length,
            p = world(b, seat);
          seats.push(seat);
          xy[2 * i] = p.x;
          xy[2 * i + 1] = p.y;
          const col = Math.floor(((p.x - x) * k) / 4) + 4,
            row = Math.floor(((p.y - y) * k) / 4) + 4;
          if (
            col < 0 ||
            col >= stride ||
            row < 0 ||
            row * stride >= heads.length
          ) {
            clearStamps();
            return;
          }
          const key = row * stride + col;
          next[i] = heads[key];
          heads[key] = i + 1;
        }
      }
      const objectsIndex = objects.length
        ? createSpatialIndex(objects, 128)
        : undefined;
      replay = {
        xy,
        patchRegion(ctx, colors, rect) {
          const indices: number[] = [];
          const pad = k * 7 + 0.5;
          const cell = (v: number) => Math.floor(v / 4) + 4;
          const right = cell(rect.x + rect.width + pad),
            bottom = cell(rect.y + rect.height + pad);
          for (let row = cell(rect.y - pad); row <= bottom; row++)
            for (let col = cell(rect.x - pad); col <= right; col++) {
              for (let n = heads[row * stride + col]; n; n = next[n - 1]) {
                const i = n - 1,
                  cx = (xy[2 * i] - x) * k,
                  cy = (xy[2 * i + 1] - y) * k;
                if (
                  cx >= rect.x - pad &&
                  cx <= rect.x + rect.width + pad &&
                  cy >= rect.y - pad &&
                  cy <= rect.y + rect.height + pad
                )
                  indices.push(i);
              }
            }
          indices.sort((a, b) => a - b);
          let last: string | undefined,
            alpha = -1;
          const background = objectsIndex?.queryRect({
            minX: x + rect.x / k,
            minY: y + rect.y / k,
            maxX: x + (rect.x + rect.width) / k,
            maxY: y + (rect.y + rect.height) / k,
          });
          let cursor = 0;
          function paintUntil(i: number) {
            while (
              background &&
              cursor < background.length &&
              background[cursor].before <= i
            )
              paintOverviewEntries(
                ctx,
                [background[cursor++].shape],
                colors,
                k,
                theme,
              );
          }
          for (const i of indices) {
            if (background) paintUntil(i);
            const s = seats[i],
              color = overviewMarkerColor(s, colors, theme),
              opacity = s.opacity ?? 1;
            if (alpha !== opacity) ctx.globalAlpha = alpha = opacity;
            if (last !== color) ctx.fillStyle = last = color;
            ctx.fillRect(xy[i * 2] - 7, xy[i * 2 + 1] - 7, 14, 14);
          }
          if (background) paintUntil(Infinity);
        },
      };
      return xy;
    },
    () => {
      clearStamps();
      replay = undefined;
    },
    stamps,
    () => stampPixels,
  );

  /** 在整数像素边界重放相交块，保留透明席位下方的图形和原始叠放顺序。 */
  function patch(
    points: Iterable<PointXY>,
    blocks: DrawShape[],
    index: SpatialIndex<DrawShape>,
    renderer: Renderer,
  ) {
    const state = base.getState();
    if (!state) return false;
    const { x, y, k, colors, theme } = state;
    const { image, context: ctx, sprite } = base;
    const changes: PixelRect[] = [];
    const touched = new Set<DrawShape>();
    // Only replay seats whose centres can contribute to a dirty pixel.
    const cellSize = 8;
    const dirty = new Set<number>(),
      stride = Math.ceil(image.width / cellSize) + 8;
    const cell = (v: number) => Math.floor(v / cellSize);

    ctx.save();
    try {
      ctx.resetTransform();
      ctx.beginPath();
      const radius = Math.ceil(10 * k) + 1;
      for (const p of points) {
        const left = Math.floor((p.x - x) * k) - radius,
          top = Math.floor((p.y - y) * k) - radius;
        const side = 2 * radius + 1;
        const rect = { x: left, y: top, width: side, height: side };
        changes.push(rect);
        if (replay) {
          // Separate rectangular clips avoid applying a complex mask to every marker.
          ctx.save();
          try {
            ctx.beginPath();
            ctx.rect(left, top, side, side);
            ctx.clip();
            ctx.clearRect(left, top, side, side);
            ctx.setTransform(k, 0, 0, k, -x * k, -y * k);
            replay.patchRegion(ctx, colors, rect);
          } finally {
            ctx.restore();
          }
          continue;
        }
        ctx.rect(left, top, side, side);
        const pad = Math.ceil(7 * k) + 1;
        for (let j = cell(top - pad); j <= cell(top + side + pad); j++)
          for (let i = cell(left - pad); i <= cell(left + side + pad); i++)
            dirty.add(j * stride + i);

        for (const shape of index.queryRect({
          minX: left / k + x - 11,
          minY: top / k + y - 11,
          maxX: (left + side) / k + x + 11,
          maxY: (top + side) / k + y + 11,
        }))
          touched.add(shape);
      }
      if (!replay && (!touched.size || touched.size > blocks.length / 2))
        return false;
      if (!replay) {
        ctx.clip();
        ctx.clearRect(0, 0, image.width, image.height);
        ctx.setTransform(k, 0, 0, k, -x * k, -y * k);
        paintOverviewEntries(
          ctx,
          blocks.filter(
            (o) => touched.has(o) || (!o.chunk && o.b.kind !== "rows"),
          ),
          colors,
          k,
          theme,
          (p) => dirty.has(cell((p.y - y) * k) * stride + cell((p.x - x) * k)),
          undefined,
          stamps,
        );
      }
    } finally {
      ctx.restore();
    }
    if (!uploadTiles(renderer, sprite.texture, image, changes, compact))
      sprite.texture.source.update();
    return true;
  }

  return {
    sprite: base.sprite,
    get pixels() {
      return base.pixels;
    },
    get stampPixels() {
      return stampPixels;
    },
    draw: base.draw,
    patch,
    invalidate: base.invalidate,
    release: base.release,
    destroy: base.destroy,
  };
}
