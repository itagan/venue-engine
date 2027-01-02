import {
  polygonHolePoints,
  polygonPoints,
  createSpatialIndex,
  world,
  type PointXY,
  type SpatialIndex,
} from "@itagan/venue-geometry";
import { isObjectLikeKind } from "@itagan/venue-model/viewer";
import { uploadTiles, type PixelRect } from "./upload";
import { Sprite, Texture, type Renderer } from "pixi.js";
import type { DrawShape, Palette } from "./shape";
import { seatFill } from "./seat-appearance";
import { BOUNDARY_MARGIN, boundaryStyle, type ViewerTheme } from "./theme";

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
  const width = Math.min(maxSide, Math.max(1, Math.ceil(w * k)));
  const height = Math.min(maxSide, Math.max(1, Math.ceil(h * k)));
  return { k, width, height };
}

/** One bounded texture for stationary shapes at overview scale. Selected objects
 * stay in the normal vector layer during movement. Picking always uses geometry. */
export function createOverview(
  maxSide = 3072,
  compact = false,
  stampLimit = 1024 * 1024,
) {
  const image = document.createElement("canvas");
  const sprite = new Sprite();
  // Use the same readback raster path for clipped and full atlas draws.
  // Accelerated Canvas2D can antialias clipped edges differently.
  const context = image.getContext("2d", { willReadFrequently: true })!;
  sprite.visible = false;
  let key: string | undefined;
  let currentTheme: ViewerTheme | undefined;
  function markerColor(
    seat: DrawShape["list"][number],
    colors: Map<string, string>,
  ) {
    return (
      seatFill(seat, colors, currentTheme?.seat?.disabled?.color) ??
      currentTheme?.fallbackColor ??
      "#138576"
    );
  }
  let cached:
    | { x: number; y: number; k: number; colors: Map<string, string> }
    | undefined;
  // Keep clipped AA edges identical to the full pass. Bound static CPU tiles.
  const stamps = new Map<
    DrawShape["b"],
    { canvas: HTMLCanvasElement; left: number; top: number }
  >();
  let stampPixels = 0;
  function clearStamps() {
    for (const { canvas } of stamps.values()) canvas.width = canvas.height = 0;
    stamps.clear();
    stampPixels = 0;
  }
  // Replay seats and intersecting objects in original paint order.
  // Bound auxiliary memory and retain the general path for mixed geometry.
  function rowGrid(
    entries: DrawShape[],
    x: number,
    y: number,
    k: number,
    colors: Map<string, string>,
  ) {
    if (!compact) return;
    const count = entries.reduce((n, e) => n + e.list.length, 0);
    if (count > 150000 || count < 2000) return;
    // Linked lists store one-based seat indices, with zero as the sentinel.
    const Links = count <= 65535 ? Uint16Array : Uint32Array;
    const seats: DrawShape["list"] = [],
      xy = new Float64Array(count * 2),
      next = new Links(count);
    const stride = Math.ceil(image.width / 4) + 8;
    const heads = new Links(stride * (Math.ceil(image.height / 4) + 8));
    const objects: {
      value: { before: number; shape: DrawShape };
      bounds: { minX: number; minY: number; maxX: number; maxY: number };
    }[] = [];
    for (const shape of entries) {
      const { b, list } = shape;
      if (
        (b.kind === "boundary" && currentTheme?.boundaryStyle) ||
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
        paint(target, [{ ...shape, list: [] }], colors, k);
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
        if (col < 0 || col >= stride || row < 0 || row * stride >= heads.length)
          return;
        const key = row * stride + col;
        next[i] = heads[key];
        heads[key] = i + 1;
      }
    }
    const objectsIndex = objects.length
      ? createSpatialIndex(objects, 128)
      : undefined;
    const patchRegion = (
      ctx: CanvasRenderingContext2D,
      colors: Map<string, string>,
      rect: PixelRect,
    ) => {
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
          paint(ctx, [background[cursor++].shape], colors, k);
      }
      for (const i of indices) {
        if (background) paintUntil(i);
        const s = seats[i],
          color = markerColor(s, colors),
          opacity = s.opacity ?? 1;
        if (alpha !== opacity) ctx.globalAlpha = alpha = opacity;
        if (last !== color) ctx.fillStyle = last = color;
        ctx.fillRect(xy[i * 2] - 7, xy[i * 2 + 1] - 7, 14, 14);
      }
      if (background) paintUntil(Infinity);
    };
    return { patchRegion, xy };
  }
  let replay: ReturnType<typeof rowGrid>;
  function invalidate() {
    clearStamps();
    replay = undefined;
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
    currentTheme = theme;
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
    const ctx = context;
    ctx.clearRect(0, 0, image.width, image.height);
    ctx.setTransform(k, 0, 0, k, -x * k, -y * k);
    const colors = new Map(palette.map((p) => [p.id, p.color]));
    replay = rowGrid(entries, x, y, k, colors);
    if (!replay) clearStamps();
    paint(ctx, entries, colors, k, undefined, replay?.xy);
    cached = { x, y, k, colors };
    if (sprite.texture === Texture.EMPTY)
      sprite.texture = Texture.from(image, true);
    else {
      sprite.texture.source.resize(image.width, image.height);
      sprite.texture.source.update();
      sprite.texture.update();
    }
    sprite.position.set(x, y);
    sprite.scale.set(1 / k);
    sprite.visible = true;
    key = id;
  }
  function paint(
    ctx: CanvasRenderingContext2D,
    entries: DrawShape[],
    colors: Map<string, string>,
    k: number,
    dirty?: (p: PointXY) => boolean,
    xy?: Float64Array,
  ) {
    let offset = 0;
    for (const { b, list } of entries) {
      ctx.save();
      ctx.globalAlpha = 1;
      const stamp = stamps.get(b);
      if (stamp) {
        ctx.save();
        ctx.resetTransform();
        ctx.drawImage(stamp.canvas, stamp.left, stamp.top);
        ctx.restore();
      }
      ctx.translate(b.x, b.y);
      ctx.rotate((b.rotation * Math.PI) / 180);
      const boundary =
        !stamp && b.kind === "boundary"
          ? boundaryStyle(
              currentTheme,
              b,
              b.tint ??
                colors.get(b.band) ??
                currentTheme?.fallbackColor ??
                "#70817c",
            )
          : undefined;
      if (!stamp && isObjectLikeKind(b.kind)) {
        ctx.fillStyle = b.color || currentTheme?.fallbackColor || "#1f2937";
        const points = polygonPoints(b);
        const holes = polygonHolePoints(b);
        if (points) {
          ctx.beginPath();
          for (const p of points) ctx.lineTo(p.x, p.y);
          ctx.closePath();
          for (const ring of holes ?? []) {
            ring.forEach((p, i) =>
              i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
            );
            ctx.closePath();
          }
          ctx.fill(holes?.length ? "evenodd" : "nonzero");
        } else ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      } else if (!stamp && (b.kind === "standing" || boundary)) {
        ctx.fillStyle =
          boundary?.color ??
          b.tint ??
          colors.get(b.band) ??
          b.color ??
          "#f59e0b";
        ctx.globalAlpha = boundary?.alpha ?? 0.35 * (b.opacity ?? 1);
        const polygon = polygonPoints(b);
        const holes = polygonHolePoints(b);
        ctx.beginPath();
        if (polygon) {
          for (const p of polygon) ctx.lineTo(p.x, p.y);
          ctx.closePath();
          for (const ring of holes ?? []) {
            ring.forEach((p, i) =>
              i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y),
            );
            ctx.closePath();
          }
        } else ctx.rect(-b.w / 2, -b.h / 2, b.w, b.h);
        ctx.fill(polygon && holes?.length ? "evenodd" : "nonzero");
        ctx.globalAlpha = boundary?.strokeAlpha ?? b.opacity ?? 1;
        if (boundary?.width !== 0) {
          ctx.strokeStyle = boundary?.strokeColor ?? ctx.fillStyle;
          ctx.lineWidth = boundary?.width ?? Math.max(2, 1.5 / k);
          ctx.stroke();
        }
      } else if (!stamp && b.kind === "table") {
        ctx.fillStyle = currentTheme?.tableFill ?? "#c7d9de";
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
          color = markerColor(seat, colors);
        if (opacity !== lastOpacity) ctx.globalAlpha = lastOpacity = opacity;
        if (color !== lastColor) ctx.fillStyle = lastColor = color;
        if (xy) ctx.fillRect(xy[offset++] - 7, xy[offset++] - 7, 14, 14);
        else ctx.fillRect(p!.x - 7, p!.y - 7, 14, 14);
      }
      ctx.restore();
    }
  }

  /** 在整数像素边界重放相交块，保留透明席位下方的图形和原始叠放顺序。 */
  function patch(
    points: Iterable<PointXY>,
    blocks: DrawShape[],
    index: SpatialIndex<DrawShape>,
    renderer: Renderer,
  ) {
    if (!cached || !key) return false;
    const { x, y, k, colors } = cached;
    const ctx = context;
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

        paint(
          ctx,
          blocks.filter(
            (o) => touched.has(o) || (!o.chunk && o.b.kind !== "rows"),
          ),
          colors,
          k,
          (p) => dirty.has(cell((p.y - y) * k) * stride + cell((p.x - x) * k)),
        );
      }
    } finally {
      ctx.restore();
    }
    if (!uploadTiles(renderer, sprite.texture, image, changes, compact))
      sprite.texture.source.update();

    return true;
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
    release,
    get stampPixels() {
      return stampPixels;
    },
    get pixels() {
      return !sprite.destroyed && sprite.texture !== Texture.EMPTY
        ? image.width * image.height
        : 0;
    },
    sprite,
    patch,
    draw,
    invalidate,
    destroy: release,
  };
}
