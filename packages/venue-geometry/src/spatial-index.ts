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
 * 对少量实体（<= 32）自动退化为直接数组扫描，零内存开销。
 */
export function createSpatialIndex<T>(
  entries: ReadonlyArray<{ bounds: SpatialBounds; value: T }>,
  cellSize = 256,
): SpatialIndex<T> {
  function check(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y))
      throw new VenueError("INVALID_ARGUMENT", "非有限坐标");
  }
  function validate(b: SpatialBounds) {
    check(b.minX, b.minY);
    check(b.maxX, b.maxY);
    if (b.minX > b.maxX || b.minY > b.maxY)
      throw new VenueError("INVALID_ARGUMENT", "范围无效");
  }
  for (const { bounds } of entries) validate(bounds);
  const items: SpatialItem<T>[] = entries.map((e, order) => ({
    bounds: e.bounds,
    value: e.value,
    order,
  }));

  if (items.length <= 32 || !Number.isFinite(cellSize) || cellSize <= 0) {
    return {
      size: items.length,
      queryRect(rect) {
        validate(rect);
        const out: T[] = [];
        for (const item of items) {
          const b = item.bounds;
          if (
            b.maxX >= rect.minX &&
            b.minX <= rect.maxX &&
            b.maxY >= rect.minY &&
            b.minY <= rect.maxY
          ) {
            out.push(item.value);
          }
        }
        return out;
      },
      queryPoint(x, y) {
        check(x, y);
        const out: T[] = [];
        for (const item of items) {
          const b = item.bounds;
          if (x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY) {
            out.push(item.value);
          }
        }
        return out;
      },
    };
  }

  // Adaptive cell size so huge stadiums don't explode bucket count
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const it of items) {
    if (it.bounds.minX < minX) minX = it.bounds.minX;
    if (it.bounds.minY < minY) minY = it.bounds.minY;
    if (it.bounds.maxX > maxX) maxX = it.bounds.maxX;
    if (it.bounds.maxY > maxY) maxY = it.bounds.maxY;
  }
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const step = Math.max(
    cellSize,
    span / 128,
    Math.max(Math.abs(minX), Math.abs(minY), Math.abs(maxX), Math.abs(maxY)) *
      Number.EPSILON,
  );
  const KEY_OFFSET = 0x2000000;
  const KEY_STRIDE = 0x4000000;
  const key = (cx: number, cy: number): number | string =>
    cx >= -KEY_OFFSET && cx < KEY_OFFSET && cy >= -KEY_OFFSET && cy < KEY_OFFSET
      ? (cx + KEY_OFFSET) * KEY_STRIDE + (cy + KEY_OFFSET)
      : `${cx},${cy}`;
  const cells = new Map<number | string, SpatialItem<T>[]>();
  const globals: SpatialItem<T>[] = [];

  for (const it of items) {
    const x0 = Math.floor(it.bounds.minX / step);
    const x1 = Math.floor(it.bounds.maxX / step);
    const y0 = Math.floor(it.bounds.minY / step);
    const y1 = Math.floor(it.bounds.maxY / step);
    // Guard against degenerate giant items covering thousands of cells
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 256) {
      globals.push(it);
      continue;
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const k = key(cx, cy);
        let bucket = cells.get(k);
        if (!bucket) {
          bucket = [];
          cells.set(k, bucket);
        }
        bucket.push(it);
      }
    }
  }

  let stamp = 0;
  const seen = new Int32Array(items.length);

  function collectCandidate(
    it: SpatialItem<T>,
    matched: SpatialItem<T>[],
    test: (b: SpatialBounds) => boolean,
  ) {
    if (seen[it.order] === stamp) return;
    seen[it.order] = stamp;
    if (test(it.bounds)) matched.push(it);
  }

  return {
    size: items.length,
    queryRect(rect) {
      validate(rect);
      stamp++;
      if (stamp >= 0x7fffffff) {
        stamp = 1;
        seen.fill(0);
      }
      if (
        rect.maxX < minX ||
        rect.maxY < minY ||
        rect.minX > maxX ||
        rect.minY > maxY
      )
        return [];
      const x0 = Math.floor(Math.max(rect.minX, minX) / step);
      const x1 = Math.floor(Math.min(rect.maxX, maxX) / step);
      const y0 = Math.floor(Math.max(rect.minY, minY) / step);
      const y1 = Math.floor(Math.min(rect.maxY, maxY) / step);
      const matched: SpatialItem<T>[] = [];
      const test = (b: SpatialBounds) =>
        b.maxX >= rect.minX &&
        b.minX <= rect.maxX &&
        b.maxY >= rect.minY &&
        b.minY <= rect.maxY;
      if ((x1 - x0 + 1) * (y1 - y0 + 1) > items.length)
        return items.filter((it) => test(it.bounds)).map((it) => it.value);
      for (const it of globals) collectCandidate(it, matched, test);
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          const bucket = cells.get(key(cx, cy));
          if (!bucket) continue;
          for (const it of bucket) collectCandidate(it, matched, test);
        }
      }
      matched.sort((a, b) => a.order - b.order);
      return matched.map((m) => m.value);
    },
    queryPoint(x, y) {
      check(x, y);
      stamp++;
      if (stamp >= 0x7fffffff) {
        stamp = 1;
        seen.fill(0);
      }
      const cx = Math.floor(x / step);
      const cy = Math.floor(y / step);
      const matched: SpatialItem<T>[] = [];
      const test = (b: SpatialBounds) =>
        x >= b.minX && x <= b.maxX && y >= b.minY && y <= b.maxY;
      for (const it of globals) collectCandidate(it, matched, test);
      const bucket = cells.get(key(cx, cy));
      if (bucket) {
        for (const it of bucket) collectCandidate(it, matched, test);
      }
      matched.sort((a, b) => a.order - b.order);
      return matched.map((m) => m.value);
    },
  };
}
