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

const roundMm = (value: number) => Math.round(value * 1000) / 1000;

/** Build separate axis buckets for drag snapping and a 2D index for selection. */
export function createAlignmentIndex<T = unknown>(
  items: readonly AlignmentItem<T>[],
  cellSize = 8,
): AlignmentIndex<T> {
  const step = Number.isFinite(cellSize) && cellSize > 0 ? cellSize : 8;

  const { queryRect } = createSpatialIndex(items, step);
  const cell = (n: number) => Math.floor(n / step);
  // Reuse the ID table across drag frames. Opaque tokens never retain result
  // arrays and cannot wrap around, even in long-lived editors.
  const seen = new Map<string, object>();
  function axisIndex(start: "minX" | "minY", end: "maxX" | "maxY") {
    const buckets = new Map<number, AlignmentItem<T>[]>();
    // Avoid unbounded bucket walks for very wide items and coordinates where
    // adding one no longer advances the cell number.
    const bounded = (a: number, b: number) =>
      Number.isSafeInteger(a) && Number.isSafeInteger(b) && b - a <= 256;

    for (const item of items) {
      const a = cell(item.bounds[start]),
        b = cell(item.bounds[end]);
      if (!bounded(a, b)) {
        buckets.clear();
        break;
      }
      for (let i = a; i <= b; i++) {
        const bucket = buckets.get(i);
        if (bucket) bucket.push(item);
        else buckets.set(i, [item]);
      }
    }
    return (min: number, max: number) => {
      if (!(min <= max)) return [];
      const a = cell(min),
        b = cell(max);
      const overlaps = (item: AlignmentItem<T>) =>
        item.bounds[end] >= min && item.bounds[start] <= max;
      const token = {};
      const result: AlignmentItem<T>[] = [];
      function collect(list: readonly AlignmentItem<T>[]) {
        for (const item of list) {
          if (seen.get(item.id) === token || !overlaps(item)) continue;
          seen.set(item.id, token);
          result.push(item);
        }
      }
      if (buckets.size && bounded(a, b)) {
        for (let i = a; i <= b; i++) {
          const bucket = buckets.get(i);
          if (bucket) collect(bucket);
        }
      } else {
        // Same order as visiting buckets from left to right, stable on ties.
        const first = (item: AlignmentItem<T>) =>
          Math.max(a, cell(item.bounds[start]));
        collect(items.filter(overlaps).sort((l, r) => first(l) - first(r)));
      }
      return result;
    };
  }
  const lookup = { x: axisIndex("minX", "maxX"), y: axisIndex("minY", "maxY") };
  return {
    cellSize: step,
    items,
    queryAxisWindow: (axis, min, max) => lookup[axis](min, max),
    queryRect,
  };
}

/** Snap a moving bounding box against bounds-center and neighbor targets. */
export function snapBoxTranslation<T = unknown>(
  moving: SpatialBounds,
  rawDx: number,
  rawDy: number,
  index: AlignmentIndex<T>,
  options: AlignmentSnapOptions = {},
): SnapTranslationResult {
  const snap = options.snap ?? true;
  const snapTol = Math.max(0, options.snapTolerance ?? 0.25);
  const displayTol = Math.max(0, options.displayTolerance ?? snapTol);
  const windowTolerance = Math.max(snapTol, displayTol);
  const threshold = snap ? snapTol : displayTol;
  const grid = options.gridStep ?? 0;
  const guides: AlignmentGuide[] = [];

  function resolve(
    axis: "x" | "y",
    delta: number,
    crossDelta: number,
    start: "minX" | "minY",
    end: "maxX" | "maxY",
    crossStart: "minX" | "minY",
    crossEnd: "maxX" | "maxY",
  ) {
    const mid = (moving[start] + moving[end]) / 2 + delta;
    const low = moving[start] + delta,
      high = moving[end] + delta;
    const candidates = index.queryAxisWindow(
      axis,
      low - windowTolerance,
      high + windowTolerance,
    );
    let best = threshold,
      bestRank = Infinity;
    let correction = 0,
      position = 0;
    let target: SpatialBounds | undefined;
    let targetEdge: AlignmentGuide["targetEdge"];
    let targetId: string | undefined;
    // Compare all three moving anchors in one visit. For equal distances
    // prefer center, then min, then max, preserving target insertion order.
    function consider(
      b: SpatialBounds,
      edge: AlignmentGuide["targetEdge"],
      value: number,
      id?: string,
    ) {
      let diff = value - mid;
      let rank = 0;
      if (Math.abs(value - low) < Math.abs(diff)) {
        diff = value - low;
        rank = 1;
      }
      if (Math.abs(value - high) < Math.abs(diff)) {
        diff = value - high;
        rank = 2;
      }
      const distance = Math.abs(diff);
      if (!(distance <= best) || distance === Infinity) return;
      if (distance === best && rank >= bestRank) return;
      best = distance;
      bestRank = rank;
      target = b;
      targetEdge = edge;
      targetId = id;
      position = value;
      correction = diff;
    }
    const bounds = options.bounds;
    if (bounds) consider(bounds, "center", (bounds[start] + bounds[end]) / 2);
    for (const item of candidates) {
      if (options.excludeIds?.has(item.id)) continue;
      const b = item.bounds;
      const lo = axis === "x" ? b.minX : b.minY,
        hi = axis === "x" ? b.maxX : b.maxY;
      consider(b, "center", (lo + hi) / 2, item.id);
      consider(b, "min", lo, item.id);
      consider(b, "max", hi, item.id);
    }
    if (target) {
      guides.push({
        axis,
        position: roundMm(position),
        from: roundMm(
          Math.min(target[crossStart], moving[crossStart] + crossDelta),
        ),
        to: roundMm(Math.max(target[crossEnd], moving[crossEnd] + crossDelta)),
        kind:
          targetId === undefined
            ? "bounds-center"
            : targetEdge === "center"
              ? "target-center"
              : "target-edge",
        targetId,
        targetEdge,
        movingEdge: bestRank === 0 ? "center" : bestRank === 1 ? "min" : "max",
      });
      return snap ? roundMm(delta + correction) : delta;
    }
    if (snap && Number.isFinite(grid) && grid > 0)
      return roundMm(delta + (Math.round(mid / grid) * grid - mid));
    return delta;
  }

  return {
    dx: resolve("x", rawDx, rawDy, "minX", "maxX", "minY", "maxY"),
    dy: resolve("y", rawDy, rawDx, "minY", "maxY", "minX", "maxX"),
    guides,
  };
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
