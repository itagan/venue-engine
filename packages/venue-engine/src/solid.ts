import type { Position3 } from "@itagan/venue-model";
type Point = Pick<Position3, "x" | "z">;
function rotate(p: Point, origin: Point, degrees: number) {
  const a = (degrees * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    x = p.x - origin.x,
    z = p.z - origin.z;
  return { x: origin.x + c * x - s * z, z: origin.z + s * x + c * z };
}
function footprint(e: {
  position: Position3;
  rotation: number;
  width: number;
  depth: number;
  outline?: readonly Position3[];
}): Point[] {
  if (e.outline?.length) return e.outline.map((p) => ({ ...p }));
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, z]) =>
    rotate(
      {
        x: e.position.x + (x * e.width) / 2,
        z: e.position.z + (z * e.depth) / 2,
      },
      e.position,
      e.rotation,
    ),
  );
}
function bounds(points: readonly Point[]) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const { x, z } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, z);
    maxY = Math.max(maxY, z);
  }
  return { minX, maxX, minY, maxY };
}
function contains(
  poly: readonly Point[],
  p: Point,
  holes?: readonly (readonly Point[])[],
) {
  const inRing = (ring: readonly Point[]) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i],
        b = ring[j];
      if (
        a.z > p.z !== b.z > p.z &&
        p.x < a.x + ((p.z - a.z) * (b.x - a.x)) / (b.z - a.z)
      )
        inside = !inside;
    }
    return inside;
  };
  if (!inRing(poly)) return false;
  return !holes?.some(inRing);
}
function side(a: Point, b: Point, p: Point) {
  return Math.sign((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x));
}
function ringsCross(a: Point[], b: Point[]) {
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      const p = a[i],
        q = a[(i + 1) % a.length],
        r = b[j],
        s = b[(j + 1) % b.length];
      if (
        Math.max(p.x, q.x) < Math.min(r.x, s.x) ||
        Math.max(r.x, s.x) < Math.min(p.x, q.x) ||
        Math.max(p.z, q.z) < Math.min(r.z, s.z) ||
        Math.max(r.z, s.z) < Math.min(p.z, q.z)
      )
        continue;
      if (
        side(p, q, r) * side(p, q, s) <= 0 &&
        side(r, s, p) * side(r, s, q) <= 0
      )
        return true;
    }
  return false;
}
// Closed footprints. Include collinear contact, concave outlines, holes and full containment.
function intersects(
  a: Point[],
  b: Point[],
  aHoles?: Point[][],
  bHoles?: Point[][],
) {
  if (contains(a, b[0], aHoles) || contains(b, a[0], bHoles)) return true;
  const aRings = aHoles?.length ? [a, ...aHoles] : [a];
  const bRings = bHoles?.length ? [b, ...bHoles] : [b];
  for (const ra of aRings)
    for (const rb of bRings) if (ringsCross(ra, rb)) return true;
  return false;
}

type Solid = {
  polygon: Point[];
  holes?: Point[][];
  center: Point;
  radius?: number;
  height: number;
  partId?: string;
};
function circleHits(
  center: Point,
  r: number,
  points: Point[],
  holes?: Point[][],
) {
  if (contains(points, center, holes)) return true;
  const rings = holes?.length ? [points, ...holes] : [points];
  return rings.some((ring) =>
    ring.some((a, i) => {
      const b = ring[(i + 1) % ring.length],
        dx = b.x - a.x,
        dz = b.z - a.z;
      const t = Math.max(
        0,
        Math.min(
          1,
          ((center.x - a.x) * dx + (center.z - a.z) * dz) /
            (dx * dx + dz * dz || 1),
        ),
      );
      return Math.hypot(a.x + t * dx - center.x, a.z + t * dz - center.z) <= r;
    }),
  );
}
function overlaps(a: Solid, b: Solid) {
  if (a.radius !== undefined && b.radius !== undefined)
    return (
      Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z) <=
      a.radius + b.radius
    );
  if (a.radius !== undefined)
    return circleHits(a.center, a.radius, b.polygon, b.holes);
  if (b.radius !== undefined)
    return circleHits(b.center, b.radius, a.polygon, a.holes);
  return intersects(a.polygon, b.polygon, a.holes, b.holes);
}

/** Euclidean distance to the nearest edge of a closed polygon (including holes). */
function edgeGap(p: Point, poly: Point[], holes?: Point[][]) {
  let min = Infinity;
  const rings = holes?.length ? [poly, ...holes] : [poly];
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        dx = b.x - a.x,
        dz = b.z - a.z;
      const t = Math.min(
        1,
        Math.max(
          0,
          ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1),
        ),
      );
      min = Math.min(min, Math.hypot(p.x - a.x - dx * t, p.z - a.z - dz * t));
    }
  return min;
}
function separation(a: Solid, b: Solid) {
  if (overlaps(a, b)) return 0;
  if (a.radius !== undefined && b.radius !== undefined)
    return (
      Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z) -
      a.radius -
      b.radius
    );
  if (a.radius !== undefined)
    return edgeGap(a.center, b.polygon, b.holes) - a.radius;
  if (b.radius !== undefined)
    return edgeGap(b.center, a.polygon, a.holes) - b.radius;
  let gap = Infinity;
  const aVerts = a.holes?.length ? [a.polygon, ...a.holes].flat() : a.polygon;
  const bVerts = b.holes?.length ? [b.polygon, ...b.holes].flat() : b.polygon;
  for (const p of aVerts) gap = Math.min(gap, edgeGap(p, b.polygon, b.holes));
  for (const p of bVerts) gap = Math.min(gap, edgeGap(p, a.polygon, a.holes));
  return gap;
}

export {
  rotate,
  footprint,
  bounds,
  overlaps,
  separation,
  contains,
  intersects,
  type Point,
  type Solid,
};
