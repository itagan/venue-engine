import {
  polygonHolePoints,
  polygonPoints,
  world,
  type PointXY,
} from "@itagan/venue-geometry";
import { isObjectLikeKind } from "@itagan/venue-model/viewer";
import { Sprite, Texture } from "pixi.js";
import type { DrawShape, Palette } from "./shape";
import { seatFill } from "./seat-appearance";
import { BOUNDARY_MARGIN, boundaryStyle, type ViewerTheme } from "./theme";

export type OverviewStamp = {
  canvas: HTMLCanvasElement;
  left: number;
  top: number;
};

export interface OverviewBase {
  readonly image: HTMLCanvasElement;
  readonly context: CanvasRenderingContext2D;
  readonly sprite: Sprite;
  readonly pixels: number;
  readonly stampPixels: number;
  getState():
    | {
        x: number;
        y: number;
        k: number;
        colors: Map<string, string>;
        theme?: ViewerTheme;
      }
    | undefined;
  invalidate(): void;
  release(): void;
  destroy(): void;
  draw(
    shapes: DrawShape[],
    palette: Palette,
    exclude: ReadonlySet<string>,
    versionKey?: string,
    theme?: ViewerTheme,
  ): void;
}

/**
 * Compute overview canvas scale and integer pixel dimensions.
 * In `compact` mode, enforces a pixel-area cap in addition to `maxSide` so
 * near-square mid-size venues (e.g. 10k seats) do not spike overview VRAM
 * above wide high-density venues.
 */
export function computeOverviewSize(
  worldWidth: number,
  worldHeight: number,
  maxSide: number,
  compact: boolean,
): { k: number; width: number; height: number } {
  const w = Math.max(worldWidth, 1);
  const h = Math.max(worldHeight, 1);
  const span = Math.max(w, h, 1);
  const maxPixels =
    compact && maxSide >= 768
      ? Math.floor(maxSide * maxSide * 0.55)
      : maxSide * maxSide;
  const areaScale = Math.sqrt(maxPixels / Math.max(1, w * h));
  const k = Math.min(0.65, maxSide / span, areaScale);
  return {
    k,
    width: Math.min(maxSide, Math.max(1, Math.ceil(w * k))),
    height: Math.min(maxSide, Math.max(1, Math.ceil(h * k))),
  };
}

export function overviewMarkerColor(
  seat: DrawShape["list"][number],
  colors: Map<string, string>,
  theme?: ViewerTheme,
) {
  return (
    seatFill(seat, colors, theme?.seat?.disabled?.color) ??
    theme?.fallbackColor ??
    "#138576"
  );
}

function tracePoly(
  ctx: CanvasRenderingContext2D,
  polygon: PointXY[],
  holes?: PointXY[][],
) {
  for (const p of polygon) ctx.lineTo(p.x, p.y);
  ctx.closePath();
  for (const ring of holes ?? []) {
    ring.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
}

export function paintOverviewEntries(
  ctx: CanvasRenderingContext2D,
  entries: DrawShape[],
  colors: Map<string, string>,
  k: number,
  theme?: ViewerTheme,
  dirty?: (p: PointXY) => boolean,
  xy?: Float64Array,
  stamps?: ReadonlyMap<DrawShape["b"], OverviewStamp>,
) {
  let offset = 0;
  for (const { b, list } of entries) {
    ctx.save();
    ctx.globalAlpha = 1;
    const stamp = stamps?.get(b);
    if (stamp) {
      ctx.save();
      ctx.resetTransform();
      ctx.drawImage(stamp.canvas, stamp.left, stamp.top);
      ctx.restore();
    }
    ctx.translate(b.x, b.y);
    ctx.rotate((b.rotation * Math.PI) / 180);
    if (!stamp) {
      const points = polygonPoints(b);
      const holes = polygonHolePoints(b);
      const boundary =
        b.kind === "boundary"
          ? boundaryStyle(
              theme,
              b,
              b.tint ?? colors.get(b.band) ?? theme?.fallbackColor ?? "#70817c",
            )
          : undefined;
      if (isObjectLikeKind(b.kind)) {
        ctx.fillStyle = b.color || theme?.fallbackColor || "#1f2937";
        if (points) {
          ctx.beginPath();
          tracePoly(ctx, points, holes);
          ctx.fill(holes?.length ? "evenodd" : "nonzero");
        } else ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      } else if (b.kind === "standing" || boundary) {
        ctx.fillStyle =
          boundary?.color ??
          b.tint ??
          colors.get(b.band) ??
          b.color ??
          "#f59e0b";
        ctx.globalAlpha = boundary?.alpha ?? 0.35 * (b.opacity ?? 1);
        ctx.beginPath();
        if (points) tracePoly(ctx, points, holes);
        else ctx.rect(-b.w / 2, -b.h / 2, b.w, b.h);
        ctx.fill(points && holes?.length ? "evenodd" : "nonzero");
        ctx.globalAlpha = boundary?.strokeAlpha ?? b.opacity ?? 1;
        if (boundary?.width !== 0) {
          ctx.strokeStyle = boundary?.strokeColor ?? ctx.fillStyle;
          ctx.lineWidth = boundary?.width ?? Math.max(2, 1.5 / k);
          ctx.stroke();
        }
      } else if (b.kind === "table") {
        ctx.fillStyle = theme?.tableFill ?? "#c7d9de";
        if (b.parts?.length)
          for (const p of b.parts)
            ctx.fillRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h);
        else if (b.tableShape === "rect")
          ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        else {
          ctx.beginPath();
          ctx.arc(0, 0, b.w / 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // At atlas scale each seat is a map marker. Keep its edges parallel to
    // the pixel grid so clipping a rotated run cannot change AA coverage.
    if (b.rotation || dirty || xy) {
      ctx.restore();
      ctx.save();
    }
    let lastColor: string | undefined,
      lastOpacity = -1;
    for (const seat of list) {
      const p = xy ? undefined : b.rotation || dirty ? world(b, seat) : seat;
      if (dirty && p && !dirty(p)) continue;
      const opacity = seat.opacity ?? 1,
        color = overviewMarkerColor(seat, colors, theme);
      if (opacity !== lastOpacity) ctx.globalAlpha = lastOpacity = opacity;
      if (color !== lastColor) ctx.fillStyle = lastColor = color;
      if (xy) ctx.fillRect(xy[offset++] - 7, xy[offset++] - 7, 14, 14);
      else ctx.fillRect(p!.x - 7, p!.y - 7, 14, 14);
    }
    ctx.restore();
  }
}

/** One bounded texture for stationary shapes at overview scale. Selected objects
 * stay in the normal vector layer during movement. Picking always uses geometry. */
export function createOverview(
  maxSide = 3072,
  compact = false,
  prepare?: (
    entries: DrawShape[],
    x: number,
    y: number,
    k: number,
    colors: Map<string, string>,
    theme?: ViewerTheme,
  ) => Float64Array | undefined,
  onInvalidate?: () => void,
  stamps?: ReadonlyMap<DrawShape["b"], OverviewStamp>,
  getStampPixels?: () => number,
): OverviewBase {
  const image = document.createElement("canvas");
  const sprite = new Sprite();
  // Use the same readback raster path for clipped and full atlas draws.
  // Accelerated Canvas2D can antialias clipped edges differently.
  const context = image.getContext("2d", { willReadFrequently: true })!;
  sprite.visible = false;
  let key: string | undefined;
  let cached:
    | {
        x: number;
        y: number;
        k: number;
        colors: Map<string, string>;
        theme?: ViewerTheme;
      }
    | undefined;

  function invalidate() {
    onInvalidate?.();
    cached = undefined;
    key = undefined;
  }
  function draw(
    shapes: DrawShape[],
    palette: Palette,
    exclude: ReadonlySet<string>,
    versionKey?: string,
    theme?: ViewerTheme,
  ) {
    // Delimit arbitrary IDs unambiguously, including commas in imported IDs.
    const id = exclude.size
      ? JSON.stringify([versionKey, ...[...exclude].sort()])
      : (versionKey ?? "");
    if (id === key) {
      sprite.visible = true;
      return;
    }
    const entries = exclude.size
      ? shapes.filter((s) => !exclude.has(s.b.id))
      : shapes;
    if (!entries.length) {
      release();
      return;
    }
    // Drop the old replay arrays and stamps before resizing or allocating.
    invalidate();
    let x = Infinity,
      y = Infinity,
      r = -Infinity,
      bottom = -Infinity;
    for (const { b, w, h, cy } of entries) {
      const radius = Math.hypot(w, h) / 2 + Math.abs(cy) + BOUNDARY_MARGIN;
      x = Math.min(x, b.x - radius);
      y = Math.min(y, b.y - radius);
      r = Math.max(r, b.x + radius);
      bottom = Math.max(bottom, b.y + radius);
    }
    const { k, width, height } = computeOverviewSize(
      r - x,
      bottom - y,
      maxSide,
      compact,
    );
    if (image.width !== width) image.width = width;
    if (image.height !== height) image.height = height;
    context.resetTransform();
    context.clearRect(0, 0, width, height);
    context.setTransform(k, 0, 0, k, -x * k, -y * k);
    const colors = new Map(palette.map((p) => [p.id, p.color]));
    const xy = prepare?.(entries, x, y, k, colors, theme);
    paintOverviewEntries(
      context,
      entries,
      colors,
      k,
      theme,
      undefined,
      xy,
      stamps,
    );
    cached = { x, y, k, colors, theme };
    if (sprite.texture === Texture.EMPTY)
      sprite.texture = Texture.from(image, true);
    else {
      sprite.texture.source.resize(width, height);
      sprite.texture.source.update();
      sprite.texture.update();
    }
    sprite.position.set(x, y);
    sprite.scale.set(1 / k);
    sprite.visible = true;
    key = id;
  }
  function release() {
    invalidate();
    if (!sprite.destroyed) sprite.visible = false;
    if (!sprite.destroyed && sprite.texture !== Texture.EMPTY) {
      const texture = sprite.texture;
      sprite.texture = Texture.EMPTY;
      texture.destroy(true);
    }
    image.width = image.height = 0;
  }
  return {
    image,
    context,
    sprite,
    getState: () => (key ? cached : undefined),
    release,
    get stampPixels() {
      return getStampPixels?.() ?? 0;
    },
    get pixels() {
      return !sprite.destroyed && sprite.texture !== Texture.EMPTY
        ? image.width * image.height
        : 0;
    },
    draw,
    invalidate,
    destroy: release,
  };
}
