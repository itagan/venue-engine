import { VenueError } from "@itagan/venue-model/viewer";
import { createSpatialIndex } from "@itagan/venue-geometry";
import type { VenueEntity, VenueSeat, Position3 } from "@itagan/venue-model";
import type { SceneCommand, SceneSnapshot } from "./session";

import {
  rotate,
  footprint,
  bounds,
  overlaps,
  separation,
  type Point,
  type Solid,
} from "./solid";
import {
  canStackOn,
  contactMode,
  isProtected,
  checkSightlines,
  type Sightline,
  type SpatialVolume,
  type OcclusionIssue,
} from "./space";
export function entityPolicy(e: VenueEntity) {
  return {
    occupiesSpace:
      e.spatial?.occupiesSpace ?? (e.kind !== "boundary" && e.kind !== "text"),
    reserveFootprint: e.spatial?.reserveFootprint ?? false,
    protected: e.spatial?.protected ?? false,
    stackable: e.spatial?.stackable ?? false,
    pickable: e.spatial?.pickable ?? true,
    blocksSight: e.spatial?.blocksSight,
  };
}
function solids(e: VenueEntity): Solid[] {
  const parts = e.appearance?.parts;
  if (parts?.length)
    return parts.map((p) => {
      const center = rotate(
        { x: e.position.x + p.x, z: e.position.z + p.z },
        e.position,
        e.rotation,
      );
      const part = {
        ...e,
        outline: undefined,
        position: { ...e.position, ...center },
        width: p.width,
        depth: p.depth,
      };
      return {
        center,
        height: p.height ?? e.height,
        polygon: footprint(part),
        partId: p.id,
      };
    });
  const round =
    !e.outline?.length &&
    e.appearance?.tableShape === "circle" &&
    e.width === e.depth;
  return [
    {
      center: e.position,
      height: e.height,
      radius: round ? e.width / 2 : undefined,
      polygon: footprint(round ? { ...e, rotation: 0 } : e),
      ...(e.holes?.length ? { holes: e.holes } : {}),
    },
  ];
}
function occupiedBounds(s: Solid) {
  if (s.radius === undefined) return bounds(s.polygon);
  const { x, z } = s.center,
    r = s.radius;
  return { minX: x - r, maxX: x + r, minY: z - r, maxY: z + r };
}
/**
 * A midpoint is safe for the entire interval if separation exceeds the
 * maximum displacement to either endpoint. Unresolved intervals fail closed.
 */
function pathRisk(speed: number, gap: (t: number) => number) {
  let remaining = 512;
  function search(lo: number, hi: number, depth: number): boolean {
    const mid = (lo + hi) / 2,
      d = gap(mid);
    if (d <= 0) return true;
    const envelope = (speed * (hi - lo)) / 2;
    if (d > envelope) return false;
    if (depth >= 20 || envelope <= 1e-5 || --remaining <= 0) return true;
    return search(lo, mid, depth + 1) || search(mid, hi, depth + 1);
  }
  return gap(0) <= 0 || gap(1) <= 0 || search(0, 1, 0);
}

export type AssemblyTarget = string | readonly string[];
export interface AssemblyCollision {
  entityId: string;
  otherId: string;
  partId?: string;
  otherPartId?: string;
  feature?: boolean;
  reason?: "footprint" | "protected" | "room" | "seat" | "path";
  seatId?: string;
  otherSeatId?: string;
  swept?: boolean;
}
export interface AssemblyMove {
  translation: Position3;
  rotation?: number;
  pivot?: Point;
  /** Snap the transformed pivot to a grid in metres. */
  grid?: number;
  /** Align nearby edges and centres after grid snap. */
  tolerance?: number;
  rejectCollisions?: boolean;
  continuous?: boolean;
  enforceRoom?: boolean;
  roomMargin?: number;
  /** Circular chair footprint and additional free space, in metres. */
  seatRadius?: number;
  seatClearance?: number;
}

/** Build once per immutable revision. Drag previews always start at the same pose. */
export function createAssemblyIndex({
  document,
  geometryRevision,
}: SceneSnapshot) {
  const byId = new Map(
    document.entities.map((e) => [e.id, { e, parts: solids(e) }]),
  );
  const entries = [...byId.values()]
    .filter(({ e }) => {
      const p = entityPolicy(e);
      return p.occupiesSpace || p.reserveFootprint || p.protected;
    })
    .flatMap(({ e, parts }) =>
      parts.map((part) => ({
        bounds: bounds(part.polygon),
        value: { e, ...part, feature: false },
      })),
    );
  for (const f of document.features ?? []) {
    if (f.role !== "obstacle" && f.role !== "corridor") continue;
    const e: VenueEntity = {
      ...f,
      kind: "object",
      height: f.height ?? Infinity,
    };
    const part = solids(e)[0];
    entries.push({
      bounds: bounds(part.polygon),
      value: { e, ...part, feature: true },
    });
  }
  const index = createSpatialIndex(entries, 4);
  const groups = new Map(document.groups?.map((g) => [g.id, g.members]));

  let seatIndex: ReturnType<typeof createSpatialIndex<VenueSeat>> | undefined;
  let seatsByOwner: Map<string, VenueSeat[]> | undefined;
  const elevations = new Map(document.floors.map((f) => [f.id, f.elevation]));
  function members(id: AssemblyTarget) {
    const ids = new Set(typeof id === "string" ? [id] : id),
      result: VenueEntity[] = [];
    for (const key of ids) {
      const children = groups.get(key);
      if (children) for (const child of children) ids.add(child);
      else {
        const item = byId.get(key);
        if (!item) throw new VenueError("UNKNOWN_ENTITY", "找不到组合或对象");
        result.push(item.e);
      }
    }
    if (!result.length) throw new VenueError("INVALID_ARGUMENT", "空组合");
    if (result.some((e) => e.floorId !== result[0].floorId))
      throw new VenueError("INVALID_ARGUMENT", "不能跨层移动");
    return result;
  }
  function plan(id: AssemblyTarget, move: AssemblyMove) {
    const items = members(id),
      excluded = new Set(items.map((e) => e.id));
    const { rotation = 0, translation, grid, tolerance = 0 } = move;
    const pivot = move.pivot ?? items[0].position;
    const { y } = translation;
    let { x, z } = translation;
    if (
      ![x, y, z, rotation, tolerance, pivot.x, pivot.z].every(
        Number.isFinite,
      ) ||
      tolerance < 0
    )
      throw new VenueError("INVALID_ARGUMENT", "变换参数无效");
    if (grid !== undefined) {
      if (!Number.isFinite(grid) || grid <= 0)
        throw new VenueError("INVALID_ARGUMENT", "网格间距无效");
      x = Math.round((pivot.x + x) / grid) * grid - pivot.x;
      z = Math.round((pivot.z + z) / grid) * grid - pivot.z;
    }
    const moving = items.flatMap((e) =>
      byId.get(e.id)!.parts.map((part) => {
        const center = rotate(part.center, pivot, rotation);
        const points =
          part.radius === undefined
            ? part.polygon.map((p) => rotate(p, pivot, rotation))
            : part.polygon.map((p) => ({
                x: p.x - part.center.x + center.x,
                z: p.z - part.center.z + center.z,
              }));
        return { e, part, points, center };
      }),
    );
    function nearby(
      e: VenueEntity,
      points: Point[],
      pad: number,
      height: number,
    ) {
      const b = bounds(points);
      return index
        .queryRect({
          minX: b.minX - pad,
          minY: b.minY - pad,
          maxX: b.maxX + pad,
          maxY: b.maxY + pad,
        })
        .filter(
          ({ e: o, feature, height: otherHeight }) =>
            (feature || !excluded.has(o.id)) &&
            o.floorId === e.floorId &&
            (contactMode(entityPolicy(e), entityPolicy(o)) === "footprint" ||
              (contactMode(entityPolicy(e), entityPolicy(o)) === "volume" &&
                !(
                  (canStackOn(entityPolicy(o), entityPolicy(e)) &&
                    e.position.y + y >= o.position.y + otherHeight) ||
                  (canStackOn(entityPolicy(e), entityPolicy(o)) &&
                    o.position.y >= e.position.y + y + height)
                ) &&
                e.position.y + y <= o.position.y + otherHeight &&
                e.position.y + y + height >= o.position.y)),
        );
    }
    const shift = (p: Point) => ({ x: p.x + x, z: p.z + z });
    if (tolerance) {
      let dx = Infinity,
        dz = Infinity;
      const anchors = (a: number, b: number) => [a, (a + b) / 2, b];
      function best(a: number[], b: number[], d: number) {
        for (const u of a)
          for (const v of b)
            if (Math.abs(v - u) <= tolerance && Math.abs(v - u) < Math.abs(d))
              d = v - u;
        return d;
      }
      for (const { e, points, part } of moving) {
        const projected = points.map(shift),
          b = bounds(projected);
        for (const o of nearby(e, projected, tolerance, part.height)) {
          const t = bounds(o.polygon);
          dx = best(anchors(b.minX, b.maxX), anchors(t.minX, t.maxX), dx);
          dz = best(anchors(b.minY, b.maxY), anchors(t.minY, t.maxY), dz);
        }
      }
      if (isFinite(dx)) x += dx;
      if (isFinite(dz)) z += dz;
    }
    const collisions: AssemblyCollision[] = [];
    for (const { e, part, points, center } of moving) {
      const projected = {
        ...part,
        polygon: points.map(shift),
        ...(part.holes?.length
          ? { holes: part.holes.map((h) => h.map(shift)) }
          : {}),
        center: shift(center),
      };
      for (const o of nearby(e, projected.polygon, 0, part.height)) {
        if (overlaps(projected, o))
          collisions.push({
            entityId: e.id,
            otherId: o.e.id,
            ...(isProtected(entityPolicy(e)) || isProtected(entityPolicy(o.e))
              ? { reason: "protected" as const }
              : contactMode(entityPolicy(e), entityPolicy(o.e)) === "footprint"
                ? { reason: "footprint" as const }
                : {}),
            ...(part.partId ? { partId: part.partId } : {}),
            ...(o.partId ? { otherPartId: o.partId } : {}),
            ...(o.feature ? { feature: true } : {}),
          });
      }
    }
    const {
      continuous = false,
      seatRadius,
      seatClearance = 0,
      roomMargin = 0,
    } = move;
    if (
      ![roomMargin, seatClearance, seatRadius ?? 0].every(
        (n) => Number.isFinite(n) && n >= 0,
      ) ||
      seatRadius === 0 ||
      (seatClearance > 0 && seatRadius === undefined)
    )
      throw new VenueError("INVALID_ARGUMENT", "席位半径或间距无效");
    const room = document.room;
    const enforceRoom = move.enforceRoom ?? !!room;
    if (enforceRoom && !room)
      throw new VenueError("INVALID_ARGUMENT", "缺少房间边界");
    if (seatRadius !== undefined && !seatIndex) {
      seatIndex = createSpatialIndex(
        document.seats.map((value) => {
          const { x, z } = value.position;
          return { value, bounds: { minX: x, maxX: x, minY: z, maxY: z } };
        }),
        1,
      );
      seatsByOwner = new Map();
      for (const seat of document.seats) {
        if (!seatsByOwner.has(seat.entityId))
          seatsByOwner.set(seat.entityId, []);
        seatsByOwner.get(seat.entityId)!.push(seat);
      }
    }
    function inspect(e: VenueEntity, part: Solid, seat?: VenueSeat) {
      const at = (t: number): Solid => {
        const project = (p: Point) => {
          const r = rotate(p, pivot, rotation * t);
          return { x: r.x + x * t, z: r.z + z * t };
        };
        return {
          ...part,
          center: project(part.center),
          polygon: part.polygon.map(project),
          ...(part.holes?.length
            ? { holes: part.holes.map((h) => h.map(project)) }
            : {}),
        };
      };
      const end = at(1),
        initial = seat?.position.y ?? e.position.y;
      let reach = 0;
      for (const p of part.radius === undefined ? part.polygon : [part.center])
        reach = Math.max(reach, Math.hypot(p.x - pivot.x, p.z - pivot.z));
      const speed =
        Math.hypot(x, z) + (reach * Math.abs(rotation) * Math.PI) / 180;
      if (!Number.isFinite(speed))
        throw new VenueError("INVALID_ARGUMENT", "变换溢出");
      const base = {
        entityId: e.id,
        ...(seat ? { seatId: seat.id } : {}),
        ...(part.partId ? { partId: part.partId } : {}),
      };
      const middle = continuous ? at(0.5) : end;
      const b = occupiedBounds(middle);
      const candidates = (pad: number) => {
        const r = pad + (continuous ? speed / 2 : 0);
        return {
          minX: b.minX - r,
          maxX: b.maxX + r,
          minY: b.minY - r,
          maxY: b.maxY + r,
        };
      };
      if (room && enforceRoom) {
        const left = room.origin === "northwest-floor" ? 0 : -room.width / 2,
          top = room.origin === "northwest-floor" ? 0 : -room.depth / 2;
        const floor = elevations.get(e.floorId)!;
        const wall = (s: Solid) => {
          const box = occupiedBounds(s);
          return (
            Math.min(
              box.minX - left,
              left + room.width - box.maxX,
              box.minY - top,
              top + room.depth - box.maxY,
            ) - roomMargin
          );
        };
        const outside =
          wall(end) < -1e-9 ||
          initial + y < floor - 1e-9 ||
          initial + y + part.height > floor + (room.height ?? Infinity) + 1e-9;
        const traverses =
          continuous &&
          (initial < floor - 1e-9 ||
            initial + part.height > floor + (room.height ?? Infinity) + 1e-9 ||
            (rotation
              ? pathRisk(speed, (t) => wall(at(t)) + 1e-9)
              : wall(part) < -1e-9));
        if (outside || traverses)
          collisions.push({
            ...base,
            otherId: e.floorId,
            reason: "room",
            swept: !outside,
          });
      }
      if (
        seatRadius !== undefined &&
        seatIndex &&
        (seat ||
          entityPolicy(e).occupiesSpace ||
          entityPolicy(e).reserveFootprint)
      ) {
        const extra = seatRadius + seatClearance;
        for (const other of seatIndex.queryRect(candidates(extra))) {
          if (other.floorId !== e.floorId || excluded.has(other.entityId))
            continue;
          const gap = (s: Solid) =>
            separation(s, {
              center: other.position,
              radius: seatRadius,
              polygon: [],
              height: 0,
            }) - seatClearance;
          const hit = gap(end) <= 0;
          if (hit || (continuous && pathRisk(speed, (t) => gap(at(t)))))
            collisions.push({
              ...base,
              otherId: other.entityId,
              otherSeatId: other.id,
              reason: "seat",
              swept: !hit,
            });
        }
      }
      if (!continuous && !seat) return;
      for (const other of index.queryRect(
        candidates(seat ? seatClearance : 0),
      )) {
        if (
          (!other.feature && excluded.has(other.e.id)) ||
          other.e.floorId !== e.floorId
        )
          continue;
        const mode = contactMode(
          seat ? {} : entityPolicy(e),
          entityPolicy(other.e),
        );
        if (!mode) continue;
        const gap = (s: Solid, t: number) => {
          const bottom = initial + y * t,
            otherY = other.e.position.y;
          return Math.max(
            separation(s, other) - (seat ? seatClearance : 0),
            seat || mode === "footprint"
              ? -Infinity
              : Math.max(
                  bottom - otherY - other.height,
                  otherY - bottom - part.height,
                ),
          );
        };
        const hit = gap(end, 1) <= 0;
        if (hit && !seat) continue; // already reported by exact endpoint test
        if (
          hit ||
          (continuous &&
            pathRisk(Math.max(speed, Math.abs(y)), (t) => gap(at(t), t)))
        ) {
          collisions.push({
            ...base,
            otherId: other.e.id,
            reason: seat
              ? "seat"
              : isProtected(entityPolicy(e)) ||
                  isProtected(entityPolicy(other.e))
                ? "protected"
                : mode === "footprint"
                  ? "footprint"
                  : "path",
            swept: !hit,
            ...(other.feature ? { feature: true } : {}),
            ...(other.partId ? { otherPartId: other.partId } : {}),
          });
        }
      }
    }
    if (enforceRoom || continuous || seatRadius !== undefined)
      for (const e of items) {
        for (const part of byId.get(e.id)!.parts) inspect(e, part);
        if (seatRadius !== undefined)
          for (const seat of seatsByOwner!.get(e.id) ?? [])
            inspect(
              e,
              {
                center: seat.position,
                radius: seatRadius,
                height: 0,
                polygon: [],
              },
              seat,
            );
      }
    const edits = items.map((e) => {
      return {
        entityId: e.id,
        position: {
          ...shift(rotate(e.position, pivot, rotation)),
          y: e.position.y + y,
        },
        rotation: e.rotation + rotation,
      };
    });
    if (move.rejectCollisions && collisions.length)
      throw new VenueError("CONFLICT", "对象碰撞");
    const command: SceneCommand = {
      documentId: document.id,
      baseRevision: geometryRevision,
      edits,
    };
    return { command, collisions, translation: { x, y, z } };
  }
  /** Search a bounded grid in increasing Euclidean distance. Never accept an overlapping fallback. */
  function avoid(
    id: AssemblyTarget,
    move: AssemblyMove,
    step: number,
    rings = 8,
  ) {
    if (
      !Number.isFinite(step) ||
      step <= 0 ||
      !Number.isInteger(rings) ||
      rings < 0 ||
      rings > 32
    )
      throw new VenueError("INVALID_ARGUMENT", "避让搜索参数无效");
    const first = plan(id, { ...move, rejectCollisions: false });
    if (!first.collisions.length) return first;
    const offsets: { x: number; z: number }[] = [];
    for (let x = -rings; x <= rings; x++)
      for (let z = -rings; z <= rings; z++) if (x || z) offsets.push({ x, z });
    offsets.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z);
    const t = first.translation;
    for (const { x, z } of offsets) {
      const result = plan(id, {
        ...move,
        grid: undefined,
        tolerance: 0,
        rejectCollisions: false,
        translation: { x: t.x + x * step, y: t.y, z: t.z + z * step },
      });
      if (!result.collisions.length) return result;
    }
    return undefined;
  }
  return { members, plan, avoid };
}

const ENTITY_FALLBACK_LABELS: Record<string, string> = {
  stage: "舞台",
  standing: "站立区",
  aisle: "通道",
  table: "桌台",
  wall: "墙体",
  obstacle: "障碍物",
  barrier: "护栏",
  pillar: "立柱",
  door: "出入口",
  exit: "安全出口",
  booth: "展位",
  av: "音视频设备",
  boundary: "边界",
  text: "文本标注",
  rows: "座位区",
  seating: "座位区",
};

/** Convert VenueEntity records into metric SpatialVolume[] for space checks. */
export function toSpatialVolumes(
  entities: readonly VenueEntity[],
  options?: { floorId?: string },
): SpatialVolume[] {
  const volumes: SpatialVolume[] = [];
  for (const e of entities) {
    if (options?.floorId !== undefined && e.floorId !== options.floorId)
      continue;
    const policy = entityPolicy(e);
    const label =
      e.name?.trim() || ENTITY_FALLBACK_LABELS[e.kind] || "未命名物体";
    for (const shape of solids(e)) {
      volumes.push({
        id: e.id,
        label,
        floorId: e.floorId,
        shape,
        baseY: e.position.y,
        topY: e.position.y + shape.height,
        policy,
      });
    }
  }
  return volumes;
}

/** Evaluate 2D/2.5D sightlines directly against VenueEntity records. */
export function checkEntitySightlines(
  entities: readonly VenueEntity[],
  sightlines: readonly Sightline[],
  options?: { floorId?: string },
): OcclusionIssue[] {
  return checkSightlines(toSpatialVolumes(entities, options), sightlines);
}
