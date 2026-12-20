export {
  rotate,
  footprint,
  bounds,
  overlaps,
  contains,
  intersects,
  type Point,
  type Solid,
} from "./solid";

export interface SpatialPolicy {
  /** Default true for physical objects. Independent of rendering or picking. */
  occupiesSpace?: boolean;
  /** Disallow any solid above/below this footprint on the same floor. */
  reserveFootprint?: boolean;
  /** Default follows occupancy. Only evaluated for explicit sightlines. */
  blocksSight?: boolean;
}

export type ContactMode = "footprint" | "volume" | undefined;

/**
 * Determine how two spatial policies interact on the same floor:
 * - `"footprint"`: at least one reserves its XZ footprint and the other occupies space.
 * - `"volume"`: both occupy physical space and must be tested for Y-interval overlap.
 * - `undefined`: no spatial collision test is required.
 */
export function contactMode(a: SpatialPolicy, b: SpatialPolicy): ContactMode {
  const oa = a.occupiesSpace ?? true;
  const ob = b.occupiesSpace ?? true;
  const ra = a.reserveFootprint ?? false;
  const rb = b.reserveFootprint ?? false;
  if ((ra && ob) || (rb && oa)) return "footprint";
  if (oa && ob) return "volume";
  return undefined;
}

/** Whether a spatial policy blocks explicit sightlines (defaults to `occupiesSpace`). */
export function blocksSight(policy: SpatialPolicy): boolean {
  return policy.blocksSight ?? (policy.occupiesSpace ?? true);
}
