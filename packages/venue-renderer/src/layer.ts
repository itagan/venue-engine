import {
  createTextSurface,
  memoText,
  textMargin,
  type FormatRun,
  type TextFormatter,
} from "./text";

import { createDetailBudget } from "./detail-budget";
import { rowRaster, type RowCacheSkipReason } from "./row-raster";
import type { Application, Container, Graphics } from "pixi.js";
import type { CameraContainer } from "./camera";
import {
  world,
  fitViewport,
  local,
  type PointXY,
} from "@itagan/venue-geometry";
import { shouldFlipLabels, type DrawShape, type Palette } from "./shape";
import { paintShape, paintSeatNumbers, refineLabels } from "./render";
import type { ViewerLabels, ViewerRenderHooks, ViewerTheme } from "./theme";

function distanceToChunk(shape: DrawShape, center: PointXY) {
  const box = shape.chunk?.bounds;
  if (!box) return 0; // No lower bound for unsplit geometry.
  const x = Math.max(box.minX - center.x, 0, center.x - box.maxX);
  const y = Math.max(box.minY - center.y, 0, center.y - box.maxY);
  return x * x + y * y;
}

/** Chunk bounds can overlap on rotated, curved and staggered rows. Verify the
 * first candidate against the actual seat positions in competing chunks. */
function orderByCenter<T extends DrawShape>(blocks: T[], center: PointXY) {
  const ranked = blocks.map((block) => ({
    block,
    distance: block.list.length ? distanceToChunk(block, center) : Infinity,
  }));
  ranked.sort((a, b) =>
    a.distance === b.distance ? 0 : a.distance - b.distance,
  );
  let nearest = Infinity;
  let first = 0;
  for (let i = 0; i < ranked.length && ranked[i].distance < nearest; i++) {
    const { block } = ranked[i];
    const point = local(block.b, center);
    for (const seat of block.list) {
      const dx = seat.x - point.x;
      const dy = seat.y - point.y;
      const distance = dx * dx + dy * dy;
      if (distance < nearest) {
        first = i;
        nearest = distance;
      }
    }
  }
  if (first > 0) ranked.unshift(...ranked.splice(first, 1));
  return ranked.map(({ block }) => block);
}

export interface DetailDiagnostics {
  skips: Partial<Record<RowCacheSkipReason, number>>;
  raster: number;
  vector: number;
  painted: number;
  seatsPainted: number;
  pending: number;
  labelsDeferred: boolean;
  eligible: boolean;
  rowTextureWrites: number;
  rowTextureWritePixels: number;
}

export function createLayer(
  layer: Container,
  onPaint?: (id: string, count: number) => void,
  compact = false,
  drawBlockSelection?: (
    g: Graphics,
    o: DrawShape,
    w: number,
    h: number,
    cy: number,
  ) => void,
  rowBytes = (compact ? 16 : 24) * 1024 * 1024,
  showRowLabels = true,
  formatText?: TextFormatter,
  report: (error: unknown) => void = () => {},
  overscan = compact ? 96 : 192,
) {
  const raster = rowRaster(rowBytes, compact);
  const cache = new Map<
    string | symbol,
    {
      frame: number;
      format?: FormatRun;
      textDirty?: boolean;
      shape: DrawShape;
      key: string;
      revision?: number;
      node: Container;
      resolution: number;
      labelDensity: number;
      numbers?: Container;
      pitchRevision?: number;
      skip?: RowCacheSkipReason;
    }
  >();

  let rendered: readonly DrawShape[] = [];
  const budget = createDetailBudget();
  let frame = 0;
  let refining = false;
  let wasMoving = false;
  let hadDetail = false;
  let centered:
    { source: DrawShape[]; center: PointXY; visible: DrawShape[] } | undefined;
  function draw<T extends DrawShape>(
    app: Application,
    view: CameraContainer,
    blocks: T[],
    bands: Palette,
    selection: Set<string>,
    detail: boolean,
    sameRing?: (a: T["b"], b: T["b"]) => boolean,
    hideLabels = false,
    theme?: ViewerTheme,
    labels?: ViewerLabels,
    hooks?: ViewerRenderHooks,
    rasterMaxScale = 4,
    themeVersion = 0,
    {
      pitch,
      fallback = 1.65,
      incremental = false,
      moving = false,
      dense = false,
      settleNumbers = false,
      deferNumbers = false,
      budgetMs = 4,
      diagnostics,
    }: {
      pitch?: (shape: DrawShape, scale: number, fallback: number) => boolean;
      fallback?: number;
      incremental?: boolean;
      moving?: boolean;
      dense?: boolean;
      settleNumbers?: boolean;
      deferNumbers?: boolean;
      diagnostics?: DetailDiagnostics;
      budgetMs?: number;
    } = {},
  ) {
    rendered = blocks;
    const margin = textMargin(theme?.text);
    const pixels = Math.ceil(view.scale.x * app.renderer.resolution - 1e-8);
    // Cache short labels at discrete densities. Retain their textures while zooming.
    const tier =
      pixels <= 4
        ? Math.max(3, pixels)
        : pixels <= 6
          ? 6
          : pixels <= 8
            ? 8
            : 12;
    // Only budget new work. Cached nodes retain document order on every pass.
    const splitNumbers =
      settleNumbers &&
      !hooks?.drawSeat &&
      !hooks?.drawSeatCanvas &&
      !hooks?.drawSelection;
    // A direct zoom across the threshold may have no preceding motion frame.
    if (dense && splitNumbers && detail && !hadDetail && cache.size)
      refining = true;
    hadDetail = detail;
    const start = incremental || refining ? performance.now() : 0;
    const deadline = incremental || refining ? start + budgetMs : Infinity;
    let painted = 0,
      pending = false;
    const paletteKey = bands.map((b) => b.id + ":" + b.color).join(",");
    const paletteMap = new Map(bands.map((b) => [b.id, b.color]));

    // Restore existing digits before changing density. Disposing a fringe of
    // BitmapText containers also costs CPU, so drain it over subsequent frames.
    const settling = wasMoving && !moving && !incremental;
    wasMoving = moving;
    const drain = refining && !moving && !incremental;
    let spare = moving || drain ? 64 : 0;
    const disposalLimit = settling ? 0 : detail ? 2 : 8;
    let disposed = 0;
    // Reuse cache membership stamps on camera frames. The caller may reuse
    // or mutate the blocks array, so array identity alone is insufficient.
    frame++;
    for (const block of blocks) {
      const entry = cache.get(block.chunk?.key ?? block.b.id);
      if (entry) entry.frame = frame;
    }
    function retire(id: string | symbol) {
      const entry = cache.get(id);
      if (!entry) return;
      if (entry.shape.chunk && spare > 0) {
        if (
          moving ||
          disposed >= disposalLimit ||
          (disposed > 0 && performance.now() >= deadline)
        ) {
          spare--;
          entry.node.visible = false;
          if (drain) pending = true;
          return;
        }
        disposed++;
      }
      entry.node.destroy({ children: true });
      cache.delete(id);
    }
    cache.forEach((entry, id) => {
      if (entry.frame !== frame) retire(id);
    });
    // Quantized overscan keeps cached labels stable during small pans.
    const unitSize = overscan / view.scale.x;
    const edge = (px: number) => Math.floor(px / overscan) * unitSize;
    const visible = {
      x: edge(-view.x) - unitSize,
      y: edge(-view.y) - unitSize,
      right: edge(app.screen.width - view.x) + 2 * unitSize,
      bottom: edge(app.screen.height - view.y) + 2 * unitSize,
    };

    // Numbered chunks already have a 40-unit margin for glyphs. At low
    // zoom a full extra quantization cell can cost several rows of uploads.
    const inset = compact && detail && splitNumbers ? unitSize : 0;
    // Precompute the padded rectangle once per draw, not per candidate.
    const left = visible.x + inset - 40 - margin;
    const top = visible.y + inset - 40 - margin;
    const right = visible.right - inset + 40 + margin;
    const bottom = visible.bottom - inset + 40 + margin;
    let visibleIndex = 0;
    // On a cold transition prepare the nearest chunks first, without changing z-order.
    const extentOf = (o: DrawShape) =>
      Math.hypot(o.w, o.h) / 2 + Math.abs(o.cy) + 40 + margin;
    function inView(o: DrawShape) {
      const b = o.b;
      const bounds = o.chunk?.bounds;
      const extent = o.chunk ? 0 : extentOf(o);
      return !(bounds
        ? bounds.maxX < left ||
          bounds.maxY < top ||
          bounds.minX > right ||
          bounds.minY > bottom
        : b.x + extent < visible.x ||
          b.y + extent < visible.y ||
          b.x - extent > visible.right ||
          b.y - extent > visible.bottom);
    }
    const prioritize =
      detail && !moving && (incremental || (refining && splitNumbers));
    const batched = incremental || prioritize;
    const batch = batched ? budget.begin(start, detail) : detail ? 3 : 8;
    if (!batched) budget.reset();
    let queue = blocks;
    if (prioritize) {
      const center = view.center;
      if (
        centered?.source !== blocks ||
        centered.center.x !== center.x ||
        centered.center.y !== center.y
      ) {
        centered = {
          source: blocks,
          center,
          visible: orderByCenter(blocks, center),
        };
      }
      queue = centered.visible as T[];
    } else centered = undefined;
    // Count new seat work, not cached nodes. Always allow the first chunk to progress.
    let seatsPainted = 0;
    const exhausted = (count: number) =>
      painted > 0 &&
      (painted >= batch ||
        (compact && splitNumbers && prioritize && seatsPainted + count > 80) ||
        performance.now() >= deadline);
    let first: DrawShape | undefined;
    if (incremental && !cache.size) {
      if (prioritize) first = queue.find(inView);
      else {
        const center = view.center;
        let nearest = Infinity;
        for (const block of blocks) {
          if (!inView(block)) continue;
          const d = block.chunk
            ? distanceToChunk(block, center)
            : (block.b.x - center.x) ** 2 + (block.b.y - center.y) ** 2;
          if (d < nearest) {
            nearest = d;
            first = block;
            if (!d) break;
          }
        }
      }
    }
    const allowNumbers = detail;
    queue.forEach((o) => {
      const b = o.b;
      const cacheId = o.chunk?.key ?? b.id;

      if (!inView(o)) {
        const hidden = cache.get(cacheId);
        if (hidden && o.chunk) retire(cacheId);
        else if (hidden) hidden.node.visible = false;
        return;
      }

      const detail =
        allowNumbers && (!pitch || pitch(o, view.scale.x, fallback));
      if (diagnostics && detail && o.list.length) diagnostics.eligible = true;
      const clip =
        !o.chunk &&
        o.list.length >= 1000 &&
        (detail ||
          extentOf(o) * view.scale.x >
            Math.max(app.screen.width, app.screen.height))
          ? margin
            ? { x: left, y: top, right, bottom }
            : visible
          : undefined;
      let marked = "";
      if (selection.has(b.id)) {
        marked = "block";
      } else if (selection.size) {
        const picked: string[] = [];
        for (const s of o.list) {
          if (selection.has(s.id)) {
            const k = s.key ?? "";
            picked.push(`${k.length}:${k}`);
          }
        }
        if (picked.length) marked = picked.join(",");
      }
      const joined =
        o.joined ??
        (b.layout === "fan" &&
          blocks.some(({ b: other }) => other !== b && sameRing?.(b, other)));
      const flipped =
        shouldFlipLabels(b) && Math.cos((b.rotation * Math.PI) / 180) < 0;
      const fanSelected =
        b.layout === "fan" && selection.size === 1 && marked === "block";
      const clipKey = clip
        ? `${clip.x},${clip.y},${clip.right},${clip.bottom},${b.x},${b.y},${b.rotation}`
        : "";
      let entry = cache.get(cacheId);
      const hadNumbers = !!entry?.numbers;
      const separate = splitNumbers && !!o.chunk;
      const baseDetail = detail && !separate;
      if (separate && entry && entry.pitchRevision !== o.pitchRevision) {
        entry.numbers?.destroy({ children: true });
        entry.numbers = undefined;
        entry.pitchRevision = o.pitchRevision;
      }
      // A round trip can end a few ulps above an integer density.
      const resolution = !o.chunk
        ? 0
        : moving && entry?.shape === o
          ? entry.resolution
          : Math.max(1, pixels);
      const density = moving && entry?.shape === o ? entry.labelDensity : tier;
      const key = `${theme?.text ? b.rotation : ""}|${themeVersion}|${joined ? 1 : 0}|${baseDetail ? 1 : 0}|${hideLabels ? 1 : 0}|${flipped ? 1 : 0}|${fanSelected ? 1 : 0}|${marked}|${clipKey}|${paletteKey}|${b.name ?? ""}|${b.color ?? ""}|${b.capacity ?? ""}|${b.band ?? ""}|${b.section ?? ""}|${b.mirrored ? 1 : 0}|${b.fontSize ?? ""}|${b.objectType ?? ""}|${b.tableShape ?? ""}`;
      const invalid =
        !entry ||
        entry.textDirty ||
        entry.shape !== o ||
        entry.key !== key ||
        (!separate && entry.pitchRevision !== o.pitchRevision) ||
        entry.revision !== o.visualRevision ||
        entry.shape.b.parts !== o.b.parts ||
        entry.shape.b.polygon !== o.b.polygon ||
        entry.shape.b.holes !== o.b.holes;
      // Increasing density cannot sharpen a vector fallback or make an oversized
      // run eligible for a canvas. Revisit eligibility when zooming back out.
      if (
        entry &&
        separate &&
        !invalid &&
        resolution > entry.resolution &&
        !raster.owns(entry.node)
      )
        entry.resolution = resolution;
      const resize = entry?.resolution !== resolution;
      let repainted = false;
      let pendingChunk = false;
      // Only defer density changes on valid content. Never delay a selection or status patch.
      if (
        entry &&
        !invalid &&
        resize &&
        refining &&
        ((settling && separate && detail) || exhausted(o.list.length))
      ) {
        pending = true;
        pendingChunk = true;
      } else if (!entry || invalid || resize) {
        // A count cap also bounds deferred Pixi uploads, which are outside the CPU timer.
        if (
          incremental &&
          ((first && first !== o) || exhausted(o.list.length))
        ) {
          pending = true;
          if (diagnostics && o.list.length) {
            diagnostics.pending++;
            if (detail) diagnostics.labelsDeferred = true;
          }
          if (entry) entry.node.visible = false;
          return;
        }
        seatsPainted += o.list.length;
        painted++;
        repainted = true;
        // If drawSeatCanvas is supplied, unselected chunks stay on the fast rowRaster path
        // (selected chunks automatically fall through to vector paintShape + drawSelection).
        const useVectorCustom = !!(hooks?.drawSeat && !hooks?.drawSeatCanvas);
        const format = formatText
          ? ((entry?.shape === o ? entry.format : undefined) ??
            memoText(formatText, report))
          : undefined;
        const reuse =
          !resize &&
          !useVectorCustom &&
          o.chunk &&
          entry?.shape === o &&
          entry.key === key &&
          ((!baseDetail && !theme?.text && !format) || raster.owns(entry.node))
            ? entry.node
            : undefined;
        // Number geometry and ink depend on content and selection, not raster density.
        // Only transfer on a pure resize. Patches must invalidate the old glyphs.
        const numbers =
          !invalid && resize && separate ? entry?.numbers : undefined;
        if (numbers) entry?.node.removeChild(numbers);
        if (!reuse) entry?.node.destroy({ children: true });
        else entry?.numbers?.destroy({ children: true });
        const result = useVectorCustom
          ? "custom"
          : !o.chunk
            ? "geometry"
            : raster(
                o,
                bands,
                baseDetail,
                selection,
                resolution,
                hideLabels,
                reuse,
                paletteMap,
                theme,
                labels,
                rasterMaxScale,
                hooks?.drawSeatCanvas,
                separate && !joined,
                format,
                joined,
                density,
              );
        const rasterNode = typeof result === "string" ? undefined : result;
        if (diagnostics && rasterNode) {
          diagnostics.rowTextureWrites++;
          diagnostics.rowTextureWritePixels += raster.pixelsOf(rasterNode);
        }
        const node =
          rasterNode ||
          paintShape(
            o,
            bands,
            selection,
            baseDetail,
            joined,
            clip,
            hideLabels,
            reuse,
            theme,
            labels,
            hooks,
            drawBlockSelection,
            showRowLabels,
            compact,
            format,
            density,
          );
        if (!reuse) {
          if (prioritize) layer.addChild(node);
          else layer.addChildAt(node, visibleIndex);
        }
        if (numbers) node.addChild(numbers);
        entry = {
          frame,
          labelDensity: density,
          format,
          node,
          numbers,
          resolution,
          shape: o,
          key,
          revision: o.visualRevision,
          pitchRevision: o.pitchRevision,
          skip: typeof result === "string" ? result : undefined,
        };
        cache.set(cacheId, entry);
        onPaint?.(b.id, o.list.length);
      }
      if (entry.labelDensity !== density) {
        refineLabels(entry.node, density);
        entry.labelDensity = density;
      }
      if (entry.numbers) entry.numbers.visible = detail;
      // Keep cached glyphs during zoom. Cold chunks wait for the settle budget.
      else if (separate && detail && (!deferNumbers || hadNumbers)) {
        if (!repainted && refining && exhausted(o.list.length)) {
          pendingChunk = true;
          pending = true;
        } else {
          entry.numbers = entry.node.addChild(
            paintSeatNumbers(o, selection, paletteMap, theme, entry.format),
          );
          if (!repainted) {
            seatsPainted += o.list.length;
            painted++;
            repainted = true;
            onPaint?.(b.id, o.list.length);
          }
        }
      }
      if (diagnostics && o.list.length) {
        if (raster.owns(entry.node)) diagnostics.raster++;
        else {
          diagnostics.vector++;
          const reason = entry.skip!;
          diagnostics.skips[reason] = (diagnostics.skips[reason] ?? 0) + 1;
        }
        if (repainted) diagnostics.painted++;
        if (pendingChunk) diagnostics.pending++;
        if (detail && separate && !entry.numbers)
          diagnostics.labelsDeferred = true;
      }
      if (!prioritize) {
        if (layer.children[visibleIndex] !== entry.node)
          layer.setChildIndex(entry.node, visibleIndex);
        visibleIndex++;
      }
      entry.node.visible = true;
      entry.node.position.set(b.x, b.y);
      entry.node.angle = b.rotation;
    });
    if (prioritize) {
      // Restore document order before submitting the frame, regardless of
      // which chunks were painted first or left pending.
      for (const block of blocks) {
        const node = cache.get(block.chunk?.key ?? block.b.id)?.node;
        if (!node?.visible) continue;
        if (layer.children[visibleIndex] !== node)
          layer.setChildIndex(node, visibleIndex);
        visibleIndex++;
      }
    }
    if (!pending) {
      budget.reset();
      centered = undefined;
    }
    refining = moving || (refining && pending);
    if (diagnostics) diagnostics.seatsPainted = seatsPainted;
    return pending;
  }
  return {
    draw,
    bindText: createTextSurface(layer, cache, () => rendered),
    pixels: raster.pixels,
    clear() {
      rendered = [];
      budget.reset();
      hadDetail = false;
      wasMoving = false;
      refining = false;
      centered = undefined;
      cache.clear();
    },
    release() {
      rendered = [];
      budget.reset();
      hadDetail = false;
      wasMoving = false;
      refining = false;
      centered = undefined;
      for (const entry of cache.values())
        entry.node.destroy({ children: true });
      cache.clear();
    },
  };
}
export function computeSceneWorldBounds(
  blocks: DrawShape[],
  room?: { x: number; y: number; w: number; h: number },
): { minX: number; maxX: number; minY: number; maxY: number } {
  // Include the visible room and any objects beyond its walls.
  let minX = room?.x ?? Infinity,
    maxX = room ? room.x + room.w : -Infinity,
    minY = room?.y ?? Infinity,
    maxY = room ? room.y + room.h : -Infinity;
  for (const { b, w, h, cy } of blocks) {
    for (const x of [-w / 2, w / 2])
      for (const y of [cy - h / 2, cy + h / 2]) {
        const p = world(b, { x, y });
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
  }
  return { minX, maxX, minY, maxY };
}

export function computeFitSceneFrame(
  app: Application,
  blocks: DrawShape[],
  room?: { x: number; y: number; w: number; h: number },
  options?: {
    padding?: number;
    bottomInset?: number;
    maxZoom?: number;
    bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  },
): { scale: number; cx: number; cy: number } {
  const raw = computeSceneWorldBounds(blocks, room);
  const extra = options?.bounds;
  const minX = extra ? Math.min(raw.minX, extra.minX) : raw.minX;
  const maxX = extra ? Math.max(raw.maxX, extra.maxX) : raw.maxX;
  const minY = extra ? Math.min(raw.minY, extra.minZ) : raw.minY;
  const maxY = extra ? Math.max(raw.maxY, extra.maxZ) : raw.maxY;
  const { width, height } = app.screen;
  const inset = Math.max(0, Math.min(height * 0.7, options?.bottomInset ?? 0));
  const padX = options?.padding !== undefined ? options.padding * 2 : 32;
  const padY = options?.padding !== undefined ? options.padding * 2 : 74;
  const maxZoom = options?.maxZoom ?? 1.5;
  const bounds = fitViewport(
    Math.max(400, maxX - minX),
    Math.max(300, maxY - minY),
  );
  const availW = Math.max(40, width - padX);
  const availH = Math.max(40, height - padY - inset);
  const scale = Math.max(
    0.001,
    Math.min(maxZoom, availW / bounds.width, availH / bounds.depth),
  );
  const cx = isFinite(minX) ? (minX + maxX) / 2 : 0;
  const cy = (isFinite(minY) ? (minY + maxY) / 2 : 0) + inset / 2 / scale;
  return { scale, cx, cy };
}

export function fitScene(
  app: Application,
  view: CameraContainer,
  blocks: DrawShape[],
  room?: { x: number; y: number; w: number; h: number },
  options?: {
    padding?: number;
    bottomInset?: number;
    maxZoom?: number;
    bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  },
) {
  const frame = computeFitSceneFrame(app, blocks, room, options);
  view.setZoom(frame.scale, false);
  view.moveCenter(frame.cx, frame.cy);
  return frame.scale;
}
