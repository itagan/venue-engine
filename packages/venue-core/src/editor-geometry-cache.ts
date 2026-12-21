import { geometry, type Block } from "@itagan/venue-model";

export type CachedShape = ReturnType<typeof geometry>;

/**
 * WeakMap-backed local seat geometry cache keyed by layout-affecting block fields.
 * Position and orientation are excluded so live drags keep stable shape identities.
 */
export function createGeometryCache() {
  const cache = new WeakMap<Block, { key: string; shape: CachedShape }>();
  return function shapeFor(b: Block): CachedShape {
    const key = JSON.stringify([
      b.kind,
      b.layout,
      b.fanAngle,
      b.ellipse,
      b.w,
      b.h,
      b.rows,
      b.cols,
      b.step,
      b.gap,
      b.curve,
      b.aisles,
      b.extra,
      b.start,
      b.first,
      b.numbering,
      b.rowOffsets,
      b.rowWidths,
      b.path,
      b.boundaryId,
      b.letters,
      b.rowMode,
      b.reverse,
      b.mirrored,
      b.tableShape,
      b.band,
      b.z,
      b.rise,
      b.seatNamespace,
      b.seatIds,
      b.rowBands,
      b.overrides,
    ]);
    const previous = cache.get(b);
    if (previous?.key === key) return previous.shape;
    const shape = geometry(b);
    cache.set(b, { key, shape });
    return shape;
  };
}
