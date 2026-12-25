import { createSpatialIndex, type SpatialBounds } from "./spatial-index";

export interface AlignmentItem<T = unknown> {
  readonly id: string;
  readonly bounds: SpatialBounds;
  readonly value: T;
}

export interface AlignmentGuide {
  readonly axis: "x" | "y";
  /** World-space position of the guide line along `axis`. */
  readonly position: number;
  /** Span along the orthogonal axis. */
  readonly from: number;
  readonly to: number;
  readonly kind: "bounds-center" | "target-center" | "target-edge";
  readonly targetId?: string;
  readonly targetEdge?: "min" | "center" | "max";
  readonly movingEdge?: "min" | "center" | "max";
}

export interface AlignmentIndex<T = unknown> {
  readonly cellSize: number;
  readonly items: readonly AlignmentItem<T>[];
  queryAxisWindow(
    axis: "x" | "y",
    min: number,
    max: number,
  ): AlignmentItem<T>[];
  queryRect(rect: SpatialBounds): T[];
}

export interface AlignmentSnapOptions {
  /** Whether to snap returned delta/point to the best guide or grid step. Defaults to true. */
  snap?: boolean;
  /** Fallback grid step when no guide matches within `snapTolerance`. Defaults to 0 (disabled). */
  gridStep?: number;
  /** Distance threshold for snapping to a guide. Defaults to 0.25. */
  snapTolerance?: number;
  /** Distance threshold for showing a guide line without snapping. Defaults to `snapTolerance`. */
  displayTolerance?: number;
  /** Optional outer world bounds providing center-axis alignment guides. */
  bounds?: SpatialBounds;
  /** Optional item IDs to ignore (e.g. items currently being dragged). */
  excludeIds?: ReadonlySet<string>;
}

export interface SnapTranslationResult {
  readonly dx: number;
  readonly dy: number;
  readonly guides: readonly AlignmentGuide[];
}

export interface SnapPointResult {
  readonly x: number;
  readonly y: number;
  readonly guides: readonly AlignmentGuide[];
}

const DEFAULT_CELL_SIZE = 8;

const roundMm = (value: number) => Math.round(value * 1000) / 1000;

function appendBucket<T>(
  map: Map<number, AlignmentItem<T>[]>,
  key: number,
  item: AlignmentItem<T>,
) {
  const bucket = map.get(key);
  if (bucket) bucket.push(item);
  else map.set(key, [item]);
}

/**
 * Build a headless 2D alignment index that combines `createSpatialIndex`
 * with X/Y axis band buckets for fast drag-snapping and guide lookup.
 */
export function createAlignmentIndex<T = unknown>(
  items: readonly AlignmentItem<T>[],
  cellSize = DEFAULT_CELL_SIZE,
): AlignmentIndex<T> {
  const safeCell =
    Number.isFinite(cellSize) && cellSize > 0 ? cellSize : DEFAULT_CELL_SIZE;
  const xBuckets = new Map<number, AlignmentItem<T>[]>();
  const yBuckets = new Map<number, AlignmentItem<T>[]>();
  const spatial = createSpatialIndex(
    items.map((item) => ({ bounds: item.bounds, value: item.value })),
    safeCell,
  );
  for (const item of items) {
    const x0 = Math.floor(item.bounds.minX / safeCell);
    const x1 = Math.floor(item.bounds.maxX / safeCell);
    const y0 = Math.floor(item.bounds.minY / safeCell);
    const y1 = Math.floor(item.bounds.maxY / safeCell);
    for (let bx = x0; bx <= x1; bx++) appendBucket(xBuckets, bx, item);
    for (let by = y0; by <= y1; by++) appendBucket(yBuckets, by, item);
  }
  return {
    cellSize: safeCell,
    items,
    queryAxisWindow(axis, min, max) {
      const buckets = axis === "x" ? xBuckets : yBuckets;
      const b0 = Math.floor(min / safeCell);
      const b1 = Math.floor(max / safeCell);
      const seen = new Set<string>();
      const out: AlignmentItem<T>[] = [];
      for (let b = b0; b <= b1; b++) {
        const list = buckets.get(b);
        if (!list) continue;
        for (const item of list) {
          if (seen.has(item.id)) continue;
          const lo = axis === "x" ? item.bounds.minX : item.bounds.minY;
          const hi = axis === "x" ? item.bounds.maxX : item.bounds.maxY;
          if (hi < min || lo > max) continue;
          seen.add(item.id);
          out.push(item);
        }
      }
      return out;
    },
    queryRect(rect) {
      return spatial.queryRect(rect);
    },
  };
}

interface AxisTarget {
  value: number;
  kind: AlignmentGuide["kind"];
  targetId?: string;
  targetEdge?: "min" | "center" | "max";
  minSpan: number;
  maxSpan: number;
}

function collectAxisTargets<T>(
  axis: "x" | "y",
  movingMin: number,
  movingMax: number,
  index: AlignmentIndex<T>,
  windowTolerance: number,
  bounds?: SpatialBounds,
  excludeIds?: ReadonlySet<string>,
): AxisTarget[] {
  const targets: AxisTarget[] = [];
  if (bounds) {
    const center =
      axis === "x"
        ? (bounds.minX + bounds.maxX) / 2
        : (bounds.minY + bounds.maxY) / 2;
    const minSpan = axis === "x" ? bounds.minY : bounds.minX;
    const maxSpan = axis === "x" ? bounds.maxY : bounds.maxX;
    targets.push({
      value: center,
      kind: "bounds-center",
      targetEdge: "center",
      minSpan,
      maxSpan,
    });
  }
  const candidates = index.queryAxisWindow(
    axis,
    movingMin - windowTolerance,
    movingMax + windowTolerance,
  );
  for (const item of candidates) {
    if (excludeIds?.has(item.id)) continue;
    const b = item.bounds;
    const lo = axis === "x" ? b.minX : b.minY;
    const hi = axis === "x" ? b.maxX : b.maxY;
    const orthoMin = axis === "x" ? b.minY : b.minX;
    const orthoMax = axis === "x" ? b.maxY : b.maxX;
    targets.push(
      {
        value: (lo + hi) / 2,
        kind: "target-center",
        targetId: item.id,
        targetEdge: "center",
        minSpan: orthoMin,
        maxSpan: orthoMax,
      },
      {
        value: lo,
        kind: "target-edge",
        targetId: item.id,
        targetEdge: "min",
        minSpan: orthoMin,
        maxSpan: orthoMax,
      },
      {
        value: hi,
        kind: "target-edge",
        targetId: item.id,
        targetEdge: "max",
        minSpan: orthoMin,
        maxSpan: orthoMax,
      },
    );
  }
  return targets;
}

function resolveAxis(
  axis: "x" | "y",
  anchors: readonly { value: number; edge: "min" | "center" | "max" }[],
  movingOrthoMin: number,
  movingOrthoMax: number,
  targets: readonly AxisTarget[],
  rawDelta: number,
  snapEnabled: boolean,
  gridStep: number,
  snapTolerance: number,
  displayTolerance: number,
): { delta: number; guide?: AlignmentGuide } {
  let best:
    | { diff: number; target: AxisTarget; movingEdge: "min" | "center" | "max" }
    | undefined;
  let bestAbs = Infinity;
  for (const anchor of anchors) {
    const moved = anchor.value + rawDelta;
    for (const target of targets) {
      const diff = target.value - moved;
      const absDiff = Math.abs(diff);
      if (absDiff < bestAbs) {
        bestAbs = absDiff;
        best = { diff, target, movingEdge: anchor.edge };
      }
    }
  }
  const threshold = snapEnabled ? snapTolerance : displayTolerance;
  if (best && bestAbs <= threshold) {
    const delta = snapEnabled ? roundMm(rawDelta + best.diff) : rawDelta;
    return {
      delta,
      guide: {
        axis,
        position: roundMm(best.target.value),
        from: roundMm(Math.min(best.target.minSpan, movingOrthoMin)),
        to: roundMm(Math.max(best.target.maxSpan, movingOrthoMax)),
        kind: best.target.kind,
        targetId: best.target.targetId,
        targetEdge: best.target.targetEdge,
        movingEdge: best.movingEdge,
      },
    };
  }
  if (snapEnabled && Number.isFinite(gridStep) && gridStep > 0) {
    const center = anchors.find((a) => a.edge === "center") ?? anchors[0];
    if (center) {
      const moved = center.value + rawDelta;
      const snapped = Math.round(moved / gridStep) * gridStep;
      return { delta: roundMm(rawDelta + (snapped - moved)) };
    }
  }
  return { delta: rawDelta };
}

/**
 * Snap a moving bounding box translation against bounds-center and neighbor targets.
 */
export function snapBoxTranslation<T = unknown>(
  moving: SpatialBounds,
  rawDx: number,
  rawDy: number,
  index: AlignmentIndex<T>,
  options: AlignmentSnapOptions = {},
): SnapTranslationResult {
  const snapEnabled = options.snap ?? true;
  const snapTol = Math.max(0, options.snapTolerance ?? 0.25);
  const displayTol = Math.max(0, options.displayTolerance ?? snapTol);
  const windowTol = Math.max(snapTol, displayTol);
  const gridStep = options.gridStep ?? 0;

  const movedXMin = moving.minX + rawDx;
  const movedXMax = moving.maxX + rawDx;
  const movedYMin = moving.minY + rawDy;
  const movedYMax = moving.maxY + rawDy;

  const xTargets = collectAxisTargets(
    "x",
    movedXMin,
    movedXMax,
    index,
    windowTol,
    options.bounds,
    options.excludeIds,
  );
  const yTargets = collectAxisTargets(
    "y",
    movedYMin,
    movedYMax,
    index,
    windowTol,
    options.bounds,
    options.excludeIds,
  );

  const rx = resolveAxis(
    "x",
    [
      { value: (moving.minX + moving.maxX) / 2, edge: "center" },
      { value: moving.minX, edge: "min" },
      { value: moving.maxX, edge: "max" },
    ],
    movedYMin,
    movedYMax,
    xTargets,
    rawDx,
    snapEnabled,
    gridStep,
    snapTol,
    displayTol,
  );
  const ry = resolveAxis(
    "y",
    [
      { value: (moving.minY + moving.maxY) / 2, edge: "center" },
      { value: moving.minY, edge: "min" },
      { value: moving.maxY, edge: "max" },
    ],
    movedXMin,
    movedXMax,
    yTargets,
    rawDy,
    snapEnabled,
    gridStep,
    snapTol,
    displayTol,
  );
  const guides: AlignmentGuide[] = [];
  if (rx.guide) guides.push(rx.guide);
  if (ry.guide) guides.push(ry.guide);
  return { dx: rx.delta, dy: ry.delta, guides };
}

/**
 * Snap a single 2D placement point against bounds-center and neighbor targets.
 */
export function snapPointToGuides<T = unknown>(
  x: number,
  y: number,
  index: AlignmentIndex<T>,
  options: AlignmentSnapOptions = {},
): SnapPointResult {
  const res = snapBoxTranslation(
    { minX: x, maxX: x, minY: y, maxY: y },
    0,
    0,
    index,
    options,
  );
  return {
    x: roundMm(x + res.dx),
    y: roundMm(y + res.dy),
    guides: res.guides,
  };
}
