import type { SpatialPolicy } from "@itagan/venue-model";
export type { SpatialPolicy };
import {
  VenueError,
  createSpatialIndex,
  type SpatialBounds,
} from "@itagan/venue-geometry";
import {
  bounds as footprintBounds,
  contains,
  separation,
  type Point as GroundPoint,
  type Solid,
} from "./solid";
export {
  rotate,
  footprint,
  overlaps,
  separation,
  contains,
  intersects,
  type Solid,
} from "./solid";

export { footprintBounds };

/** World coordinates in meters on the ground plane. */
export type PointXZ = GroundPoint;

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
  return policy.blocksSight ?? policy.occupiesSpace ?? true;
}

export interface SightlinePoint {
  x: number;
  y?: number;
  z: number;
}

export interface Sightline {
  id?: string;
  from: SightlinePoint;
  to: SightlinePoint;
  sourceId?: string;
  targetId?: string;
  floorId?: string;
}

export interface SpatialVolume {
  id: string;
  /** Optional human-readable label for diagnostics (e.g. entity name or fallback kind label). */
  label?: string;
  floorId?: string;
  shape: Solid;
  /** Lower elevation in world units (defaults to 0). */
  baseY?: number;
  /** Upper elevation in world units. */
  topY?: number;
  policy?: SpatialPolicy;
}

export interface OcclusionIssue {
  sightlineId?: string;
  sourceId?: string;
  targetId?: string;
  blockerId: string;
  /** Normalized ray parameter along from -> to in (0, 1). */
  t: number;
  point: { x: number; y: number; z: number };
}

function segmentIntersectionT(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  dx: number,
  dz: number,
): number | undefined {
  const rx = bx - ax;
  const rz = bz - az;
  const sx = dx - cx;
  const sz = dz - cz;
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-12) return undefined;
  const qpx = cx - ax;
  const qpz = cz - az;
  const t = (qpx * sz - qpz * sx) / denom;
  const u = (qpx * rz - qpz * rx) / denom;
  if (t > 1e-6 && t < 1 - 1e-6 && u >= -1e-6 && u <= 1 + 1e-6) return t;
  return undefined;
}

function hitVolumeT(
  from: SightlinePoint,
  to: SightlinePoint,
  volume: SpatialVolume,
): number | undefined {
  const baseY = volume.baseY ?? 0;
  const y0 = from.y ?? 0;
  const y1 = to.y ?? 0;
  const hits: number[] = [];

  const shape = volume.shape;
  const effectiveTopY = volume.topY ?? baseY + shape.height;
  if (shape.radius !== undefined) {
    const cx = shape.center.x;
    const cz = shape.center.z;
    const r = shape.radius;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const fx = from.x - cx;
    const fz = from.z - cz;
    const a = dx * dx + dz * dz;
    if (a > 1e-12) {
      const b = 2 * (fx * dx + fz * dz);
      const c = fx * fx + fz * fz - r * r;
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const root = Math.sqrt(disc);
        for (const t of [(-b - root) / (2 * a), (-b + root) / (2 * a)]) {
          if (t > 1e-6 && t < 1 - 1e-6) hits.push(t);
        }
      }
    }
  } else {
    const rings = shape.holes?.length
      ? [shape.polygon, ...shape.holes]
      : [shape.polygon];
    for (const poly of rings) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const t = segmentIntersectionT(
          from.x,
          from.z,
          to.x,
          to.z,
          a.x,
          a.z,
          b.x,
          b.z,
        );
        if (t !== undefined) hits.push(t);
      }
    }
  }

  hits.sort((u, v) => u - v);
  for (const t of hits) {
    const y = y0 + t * (y1 - y0);
    if (y >= baseY - 1e-6 && y <= effectiveTopY + 1e-6) return t;
  }

  // Fallback: midpoint strictly inside solid with elevation inside [baseY, effectiveTopY]
  const mx = (from.x + to.x) / 2;
  const mz = (from.z + to.z) / 2;
  const my = (y0 + y1) / 2;
  if (my >= baseY - 1e-6 && my <= effectiveTopY + 1e-6) {
    const inside =
      shape.radius !== undefined
        ? Math.hypot(mx - shape.center.x, mz - shape.center.z) <= shape.radius
        : contains(shape.polygon, { x: mx, z: mz }, shape.holes);
    if (inside) return 0.5;
  }
  return undefined;
}

/**
 * Evaluate explicit 2D/2.5D sightlines against spatial volumes using `blocksSight`.
 * Returns every blocking hit ordered by ray parameter `t` per sightline.
 */
export function checkSightlines(
  volumes: readonly SpatialVolume[],
  sightlines: readonly Sightline[],
): OcclusionIssue[] {
  const issues: OcclusionIssue[] = [];
  // Keep the index local to this batch. Small calls avoid the setup cost.
  const bounds =
    sightlines.length > 16
      ? volumes.map(({ shape }) => {
          if (shape.holes?.length) return;
          const b = volumeBounds(shape);
          // segmentIntersectionT accepts u just outside an edge.
          const pad = 1e-6 * Math.max(1, b.maxX - b.minX, b.maxY - b.minY);
          return {
            minX: b.minX - pad,
            maxX: b.maxX + pad,
            minY: b.minY - pad,
            maxY: b.maxY + pad,
          };
        })
      : undefined;
  for (const line of sightlines) {
    const y0 = line.from.y ?? 0;
    const y1 = line.to.y ?? 0;
    const lineIssues: OcclusionIssue[] = [];
    for (let i = 0; i < volumes.length; i++) {
      const volume = volumes[i];
      const b = bounds?.[i];
      if (
        b &&
        ((line.from.x < b.minX && line.to.x < b.minX) ||
          (line.from.x > b.maxX && line.to.x > b.maxX) ||
          (line.from.z < b.minY && line.to.z < b.minY) ||
          (line.from.z > b.maxY && line.to.z > b.maxY))
      )
        continue;
      if (volume.id === line.sourceId || volume.id === line.targetId) continue;
      if (
        line.floorId !== undefined &&
        volume.floorId !== undefined &&
        line.floorId !== volume.floorId
      ) {
        continue;
      }
      if (!blocksSight(volume.policy ?? {})) continue;
      const t = hitVolumeT(line.from, line.to, volume);
      if (t === undefined) continue;
      lineIssues.push({
        sightlineId: line.id,
        sourceId: line.sourceId,
        targetId: line.targetId,
        blockerId: volume.id,
        t,
        point: {
          x: line.from.x + t * (line.to.x - line.from.x),
          y: y0 + t * (y1 - y0),
          z: line.from.z + t * (line.to.z - line.from.z),
        },
      });
    }
    lineIssues.sort((a, b) => a.t - b.t);
    issues.push(...lineIssues);
  }
  return issues;
}

export interface ClearanceIssue {
  aId: string;
  bId: string;
  aLabel?: string;
  bLabel?: string;
  floorId?: string;
  gap: number;
  minGap: number;
}

function volumeBounds(shape: Solid) {
  if (shape.radius !== undefined) {
    const r = shape.radius;
    return {
      minX: shape.center.x - r,
      maxX: shape.center.x + r,
      minY: shape.center.z - r,
      maxY: shape.center.z + r,
    };
  }
  return footprintBounds(shape.polygon);
}

/**
 * Check minimum horizontal clearance between spatial volumes on the same floor.
 * Skips pairs with the same `id` or pairs whose policies have no spatial contact.
 *
 * Note: `contactMode` already skips pure `occupiesSpace: false` volumes; only
 * volumes that additionally set `reserveFootprint` or `protected` are checked
 * for projected footprint clearance.
 */
export function checkClearance(
  volumes: readonly SpatialVolume[],
  minGap: number,
): ClearanceIssue[] {
  if (!Number.isFinite(minGap) || minGap < 0)
    throw new VenueError("INVALID_ARGUMENT", "最小净距无效");
  const issues: ClearanceIssue[] = [];
  const checkPair = (a: SpatialVolume, b: SpatialVolume) => {
    if (a.id === b.id) return;
    if (
      a.floorId !== undefined &&
      b.floorId !== undefined &&
      a.floorId !== b.floorId
    ) {
      return;
    }
    const mode = contactMode(a.policy ?? {}, b.policy ?? {});
    if (!mode) return;
    if (mode === "volume") {
      const aBase = a.baseY ?? 0;
      const aTop = a.topY ?? aBase + a.shape.height;
      const bBase = b.baseY ?? 0;
      const bTop = b.topY ?? bBase + b.shape.height;
      const aPlanar = aTop - aBase <= 1e-6;
      const bPlanar = bTop - bBase <= 1e-6;
      if (aPlanar && bPlanar) {
        if (Math.abs(aBase - bBase) > 1e-6) return;
      } else if (aPlanar) {
        if (aBase < bBase - 1e-6 || aBase >= bTop - 1e-6) return;
      } else if (bPlanar) {
        if (bBase < aBase - 1e-6 || bBase >= aTop - 1e-6) return;
      } else if (aTop <= bBase + 1e-6 || bTop <= aBase + 1e-6) {
        return;
      }
    }
    const gap = separation(a.shape, b.shape);
    if (gap + 1e-6 < minGap) {
      issues.push({
        aId: a.id,
        bId: b.id,
        ...(a.label !== undefined ? { aLabel: a.label } : {}),
        ...(b.label !== undefined ? { bLabel: b.label } : {}),
        floorId: a.floorId ?? b.floorId,
        gap,
        minGap,
      });
    }
  };
  if (volumes.length <= 32) {
    for (let i = 0; i < volumes.length; i++) {
      for (let j = i + 1; j < volumes.length; j++) {
        checkPair(volumes[i], volumes[j]);
      }
    }
    return issues;
  }
  const hasWildcardFloor = volumes.some((v) => v.floorId === undefined);
  const groups = new Map<string | undefined, number[]>();
  if (hasWildcardFloor) {
    groups.set(
      undefined,
      volumes.map((_, i) => i),
    );
  } else {
    for (let i = 0; i < volumes.length; i++) {
      const fid = volumes[i].floorId;
      let list = groups.get(fid);
      if (!list) {
        list = [];
        groups.set(fid, list);
      }
      list.push(i);
    }
  }
  const pad = minGap + 1e-6;
  const collected: { ai: number; bi: number; issue: ClearanceIssue }[] = [];
  for (const idxs of groups.values()) {
    if (idxs.length <= 32) {
      for (let p = 0; p < idxs.length; p++) {
        const ai = idxs[p];
        const a = volumes[ai];
        for (let q = p + 1; q < idxs.length; q++) {
          const bi = idxs[q];
          const b = volumes[bi];
          const prevLen = issues.length;
          checkPair(a, b);
          if (issues.length > prevLen) {
            collected.push({ ai, bi, issue: issues.pop()! });
          }
        }
      }
      continue;
    }
    let sizeSum = 0;
    const entries = idxs.map((idx) => {
      const b = volumeBounds(volumes[idx].shape);
      sizeSum += Math.max(b.maxX - b.minX, b.maxY - b.minY);
      return {
        bounds: b,
        value: idx,
      };
    });
    const avgSize = sizeSum / idxs.length;
    const cellSize = Math.max(avgSize * 2 + pad * 2, 1);
    const index = createSpatialIndex(entries, cellSize);
    for (let p = 0; p < idxs.length; p++) {
      const ai = idxs[p];
      const eb = entries[p].bounds;
      const a = volumes[ai];
      const candidates = index.queryRect({
        minX: eb.minX - pad,
        minY: eb.minY - pad,
        maxX: eb.maxX + pad,
        maxY: eb.maxY + pad,
      });
      for (const bi of candidates) {
        if (bi <= ai) continue;
        const prevLen = issues.length;
        checkPair(a, volumes[bi]);
        if (issues.length > prevLen) {
          collected.push({ ai, bi, issue: issues.pop()! });
        }
      }
    }
  }
  collected.sort((u, v) => u.ai - v.ai || u.bi - v.bi);
  for (const item of collected) issues.push(item.issue);
  return issues;
}

export interface BoxClearanceTarget {
  readonly id: string;
  readonly box: SpatialBounds;
  readonly threshold: number;
}

export interface BoxClearanceResult {
  readonly id: string;
  readonly distance: number;
  readonly threshold: number;
  readonly from: { x: number; y: number };
  readonly to: { x: number; y: number };
  readonly halo: SpatialBounds;
  readonly overlapping: boolean;
}

function closestBoxPair(a: SpatialBounds, b: SpatialBounds) {
  const ax =
    a.maxX < b.minX
      ? a.maxX
      : a.minX > b.maxX
        ? a.minX
        : (Math.max(a.minX, b.minX) + Math.min(a.maxX, b.maxX)) / 2;
  const ay =
    a.maxY < b.minY
      ? a.maxY
      : a.minY > b.maxY
        ? a.minY
        : (Math.max(a.minY, b.minY) + Math.min(a.maxY, b.maxY)) / 2;
  const bx = Math.min(Math.max(ax, b.minX), b.maxX);
  const by = Math.min(Math.max(ay, b.minY), b.maxY);
  return {
    from: { x: ax, y: ay },
    to: { x: bx, y: by },
    distance: Math.hypot(ax - bx, ay - by),
  };
}

/**
 * Evaluate minimum axis-aligned clearance between moving boxes and protected targets.
 * Returns only geometric facts (no business labels) for targets strictly closer than `threshold`.
 */
export function evaluateBoxClearances(
  movingBoxes: readonly SpatialBounds[],
  targets: readonly BoxClearanceTarget[],
  bounds?: SpatialBounds,
): BoxClearanceResult[] {
  if (!movingBoxes.length || !targets.length) return [];
  const results: BoxClearanceResult[] = [];
  for (const target of targets) {
    const threshold = target.threshold;
    if (!Number.isFinite(threshold) || threshold <= 0) continue;
    let best: ReturnType<typeof closestBoxPair> | undefined;
    for (const box of movingBoxes) {
      const pair = closestBoxPair(box, target.box);
      if (!best || pair.distance < best.distance) best = pair;
    }
    if (!best || best.distance >= threshold - 1e-6) continue;
    const minX = bounds
      ? Math.max(bounds.minX, target.box.minX - threshold)
      : target.box.minX - threshold;
    const maxX = bounds
      ? Math.min(bounds.maxX, target.box.maxX + threshold)
      : target.box.maxX + threshold;
    const minY = bounds
      ? Math.max(bounds.minY, target.box.minY - threshold)
      : target.box.minY - threshold;
    const maxY = bounds
      ? Math.min(bounds.maxY, target.box.maxY + threshold)
      : target.box.maxY + threshold;
    results.push({
      id: target.id,
      distance: Number(best.distance.toFixed(2)),
      threshold,
      from: best.from,
      to: best.to,
      halo: { minX, maxX, minY, maxY },
      overlapping: best.distance <= 0.01,
    });
  }
  return results;
}
