import { geometry, type Block, type Shape } from "@itagan/venue-model";

export type CachedShape = Shape;

interface CacheEntry {
  deps: readonly unknown[];
  rowOffsets: readonly number[] | undefined;
  rowWidths: readonly number[] | undefined;
  shape: CachedShape;
}

function sameItems(
  a: readonly unknown[] | undefined,
  b: readonly unknown[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

function extractDeps(b: Block): readonly unknown[] {
  return [
    b.kind,
    b.layout,
    b.ellipse?.a,
    b.ellipse?.b,
    b.ellipse?.start,
    b.ellipse?.end,
    b.fanAngle,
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
    b.boundaryId,
    b.letters,
    b.rowMode,
    b.reverse,
    b.mirrored,
    b.tableShape,
    b.band,
    b.z,
    b.rise,
    b.seatNamespace ?? b.id,
    b.path,
    b.polygon,
    b.holes,
    b.seatIds,
    b.rowBands,
    b.overrides,
  ];
}

/**
 * WeakMap-backed local seat geometry cache keyed by layout-affecting block fields.
 * Uses O(1) scalar/reference comparison instead of per-frame JSON.stringify so
 * 5k/10k-seat venues avoid serializing large `seatIds`/`overrides` maps on reads.
 * Position and orientation are excluded so live drags keep stable shape identities.
 */
export function createGeometryCache() {
  const cache = new WeakMap<Block, CacheEntry>();
  return function shapeFor(b: Block, locked = false): CachedShape {
    const deps = extractDeps(b);
    const previous = cache.get(b);
    if (
      previous &&
      sameItems(previous.deps, deps) &&
      sameItems(previous.rowOffsets, b.rowOffsets) &&
      sameItems(previous.rowWidths, b.rowWidths)
    ) {
      // A lock only invalidates selection chrome. Keep expanded seat geometry.
      if (!!previous.shape.geometryLocked !== locked)
        previous.shape = { ...previous.shape, geometryLocked: locked };
      return previous.shape;
    }
    const shape: Shape = geometry(b);
    if (locked) shape.geometryLocked = true;
    cache.set(b, {
      deps,
      rowOffsets: b.rowOffsets?.slice(),
      rowWidths: b.rowWidths?.slice(),
      shape,
    });
    return shape;
  };
}
