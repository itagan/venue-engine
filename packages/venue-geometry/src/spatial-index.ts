import { VenueError } from "./errors";

export interface SpatialBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface SpatialItem<T> {
  bounds: SpatialBounds;
  value: T;
  /** 原始插入顺序，用于在查询结果中保持绘制/命中层序 */
  order: number;
}

export interface SpatialIndex<T> {
  readonly size: number;
  queryRect(rect: SpatialBounds): T[];
  queryPoint(x: number, y: number): T[];
}

/**
 * 零依赖轻量二维均匀网格空间索引，用于大规模场馆视口裁剪与命中预筛。
 * 对少量实体（<= 32）自动退化为直接数组扫描，不创建网格。
 */
export function createSpatialIndex<T>(
  entries: ReadonlyArray<{ bounds: SpatialBounds; value: T }>,
  cellSize = 256,
): SpatialIndex<T> {
  function validate(left: number, top: number, right: number, bottom: number) {
    if (
      !Number.isFinite(left) ||
      !Number.isFinite(right) ||
      !Number.isFinite(top) ||
      !Number.isFinite(bottom)
    )
      throw new VenueError("INVALID_ARGUMENT", "非有限坐标");
    if (left > right || top > bottom)
      throw new VenueError("INVALID_ARGUMENT", "范围无效");
  }

  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  const items = entries.map(({ bounds, value }, order) => {
    validate(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
    minX = Math.min(minX, bounds.minX);
    minY = Math.min(minY, bounds.minY);
    maxX = Math.max(maxX, bounds.maxX);
    maxY = Math.max(maxY, bounds.maxY);
    return { bounds, value, order };
  });

  // Use local coordinates. Each axis spans at most 128 cells plus the
  // inclusive end cell, even when the venue is far from the origin.
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const divisions = 128;
  const step = Math.max(cellSize, span / divisions);
  const cell = (v: number, origin: number) => Math.floor((v - origin) / step);
  const size = items.length;

  function query(left: number, top: number, right: number, bottom: number) {
    validate(left, top, right, bottom);
    const result: T[] = [];
    // A single bucket is already in insertion order. Only mixed buckets
    // need deduplication and sorting.
    function scan(bucket?: SpatialItem<T>[], matched?: SpatialItem<T>[]) {
      if (bucket)
        for (const item of bucket) {
          const b = item.bounds;
          if (matched && seen[item.order]) continue;
          if (
            b.maxX >= left &&
            b.minX <= right &&
            b.maxY >= top &&
            b.minY <= bottom
          ) {
            if (!matched) result.push(item.value);
            else {
              seen[item.order] = 1;
              matched.push(item);
            }
          }
        }
      return result;
    }
    if (!cells) return scan(items);
    const x0 = Math.max(0, cell(left, minX)),
      x1 = Math.min(divisions, cell(right, minX));
    const y0 = Math.max(0, cell(top, minY)),
      y1 = Math.min(divisions, cell(bottom, minY));
    if (x0 > x1 || y0 > y1) return result;
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > size) return scan(items);
    if (x0 === x1 && y0 === y1 && !globals.length) return scan(cells[x0]?.[y0]);

    const matched: SpatialItem<T>[] = [];
    scan(globals, matched);
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) scan(cells[x]?.[y], matched);
    matched.sort((a, b) => a.order - b.order);
    for (const item of matched) {
      seen[item.order] = 0;
      result.push(item.value);
    }
    return result;
  }

  const index: SpatialIndex<T> = {
    size,
    queryRect: (b) => query(b.minX, b.minY, b.maxX, b.maxY),
    queryPoint: (x, y) => query(x, y, x, y),
  };
  // Allocate columns and buckets only where needed. Both indices are
  // bounded by divisions, so sparse world coordinates never grow the array.
  const cells =
    size > 32 && cellSize > 0 && Number.isFinite(step)
      ? ([] as SpatialItem<T>[][][])
      : undefined;
  if (!cells) return index;
  const globals: SpatialItem<T>[] = [];
  const seen = new Uint8Array(size);
  for (const item of items) {
    const b = item.bounds;
    const x0 = cell(b.minX, minX),
      x1 = cell(b.maxX, minX);
    const y0 = cell(b.minY, minY),
      y1 = cell(b.maxY, minY);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 256) {
      globals.push(item);
      continue;
    }
    for (let x = x0; x <= x1; x++) {
      const buckets = (cells[x] ??= []);
      for (let y = y0; y <= y1; y++) (buckets[y] ??= []).push(item);
    }
  }
  return index;
}
