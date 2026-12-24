import { geometry, type Block } from "@itagan/venue-model";

export type CachedShape = ReturnType<typeof geometry>;

interface CacheEntry {
  deps: readonly unknown[];
  ellipseA: number | undefined;
  ellipseB: number | undefined;
  ellipseStart: number | undefined;
  ellipseEnd: number | undefined;
  shape: CachedShape;
}

function sameNumbers(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function extractDeps(b: Block): readonly unknown[] {
  return [
    b.kind,
    b.layout,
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
    b.seatNamespace,
    b.rowOffsets,
    b.rowWidths,
    b.path,
    b.polygon,
    b.seatIds,
    b.rowBands,
    b.overrides,
  ];
}

function sameDeps(
  prev: CacheEntry,
  next: readonly unknown[],
  b: Block,
): boolean {
  const el = b.ellipse;
  if (
    prev.ellipseA !== el?.a ||
    prev.ellipseB !== el?.b ||
    prev.ellipseStart !== el?.start ||
    prev.ellipseEnd !== el?.end
  ) {
    return false;
  }
  const pd = prev.deps;
  for (let i = 0; i < pd.length; i++) {
    if (Object.is(pd[i], next[i])) continue;
    // Allow small numeric arrays (rowOffsets/rowWidths) to match by value if cloned.
    if (
      (i === 25 || i === 26) &&
      sameNumbers(
        pd[i] as readonly number[] | undefined,
        next[i] as readonly number[] | undefined,
      )
    ) {
      continue;
    }
    return false;
  }
  return true;
}

/**
 * WeakMap-backed local seat geometry cache keyed by layout-affecting block fields.
 * Uses O(1) scalar/reference comparison instead of per-frame JSON.stringify so
 * 5k/10k-seat venues avoid serializing large `seatIds`/`overrides` maps on reads.
 * Position and orientation are excluded so live drags keep stable shape identities.
 */
export function createGeometryCache() {
  const cache = new WeakMap<Block, CacheEntry>();
  return function shapeFor(b: Block): CachedShape {
    const deps = extractDeps(b);
    const previous = cache.get(b);
    if (previous && sameDeps(previous, deps, b)) return previous.shape;
    const shape = geometry(b);
    cache.set(b, {
      deps,
      ellipseA: b.ellipse?.a,
      ellipseB: b.ellipse?.b,
      ellipseStart: b.ellipse?.start,
      ellipseEnd: b.ellipse?.end,
      shape,
    });
    return shape;
  };
}
