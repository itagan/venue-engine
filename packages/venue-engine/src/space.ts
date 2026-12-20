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
  /** Disallow other occupying objects from overlapping or covering this footprint. */
  protected?: boolean;
  /** Allow another non-protected occupying object to rest strictly above this object. */
  stackable?: boolean;
  /** Whether the object participates in hit picking (defaults to true). */
  pickable?: boolean;
  /** Default follows occupancy. Only evaluated for explicit sightlines. */
  blocksSight?: boolean;
}

export type ContactMode = "footprint" | "volume" | undefined;

/**
 * Determine how two spatial policies interact on the same floor:
 * - `"footprint"`: at least one reserves or protects its XZ footprint and the other occupies space.
 * - `"volume"`: both occupy physical space and must be tested for Y-interval overlap.
 * - `undefined`: no spatial collision test is required.
 */
export function contactMode(a: SpatialPolicy, b: SpatialPolicy): ContactMode {
  const oa = a.occupiesSpace ?? true;
  const ob = b.occupiesSpace ?? true;
  const ra = a.reserveFootprint ?? false;
  const rb = b.reserveFootprint ?? false;
  const pa = a.protected ?? false;
  const pb = b.protected ?? false;
  if (((ra || pa) && ob) || ((rb || pb) && oa)) return "footprint";
  if (oa && ob) return "volume";
  return undefined;
}

/** Whether a spatial policy marks an object as protected from overlap/occlusion. */
export function isProtected(policy: SpatialPolicy): boolean {
  return policy.protected ?? false;
}

/** Whether another object is allowed to rest above `base` (when neither is protected). */
export function canStackOn(base: SpatialPolicy, top: SpatialPolicy): boolean {
  return (base.stackable ?? false) && !isProtected(base) && !isProtected(top);
}

/** Whether a spatial policy participates in hit picking (defaults to true). */
export function isPickable(policy: SpatialPolicy): boolean {
  return policy.pickable ?? true;
}

/** Whether a spatial policy blocks explicit sightlines (defaults to `occupiesSpace`). */
export function blocksSight(policy: SpatialPolicy): boolean {
  return policy.blocksSight ?? (policy.occupiesSpace ?? true);
}
