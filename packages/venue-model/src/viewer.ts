import type { Position3, VenueDocument, VenueSeat } from "./document";

/**
 * 校验任意宿主直接构造的 VenueDocument（含可选 room/features）。
 * 保持在 viewer 模块内，不依赖 Plan 投影或 venue-layout。
 * 返回首个错误原因；合法时返回 undefined。
 */
export function validateVenueDocument(
  document: VenueDocument,
): string | undefined {
  if (
    !document ||
    document.schemaVersion !== 1 ||
    document.coordinates?.unit !== "m" ||
    document.coordinates.plane !== "XZ" ||
    document.coordinates.up !== "Y" ||
    document.coordinates.rotation !== "clockwise-degrees"
  )
    return "场景版本或坐标系不支持";

  const floorIds = new Set<string>();
  if (!Array.isArray(document.floors) || !document.floors.length)
    return "楼层无效";
  for (const f of document.floors) {
    if (!f?.id?.trim() || !Number.isFinite(f.elevation) || floorIds.has(f.id))
      return "楼层无效";
    floorIds.add(f.id);
  }

  const validPoint = (p: Position3 | undefined) =>
    !!p && [p.x, p.y, p.z].every(Number.isFinite);

  if (document.room !== undefined) {
    const r = document.room;
    if (
      !r ||
      !Number.isFinite(r.width) ||
      r.width <= 0 ||
      !Number.isFinite(r.depth) ||
      r.depth <= 0 ||
      (r.height !== undefined && (!Number.isFinite(r.height) || r.height < 0))
    )
      return "场地边界无效";
  }

  if (document.features !== undefined) {
    if (!Array.isArray(document.features)) return "空间要素无效";
    const featureIds = new Set<string>();
    const validRoles = new Set([
      "boundary",
      "zone",
      "obstacle",
      "corridor",
      "entrance",
      "exit",
    ]);
    for (const f of document.features) {
      if (
        !f?.id?.trim() ||
        featureIds.has(f.id) ||
        !floorIds.has(f.floorId) ||
        !validRoles.has(f.role) ||
        !validPoint(f.position) ||
        ![f.width, f.depth, f.rotation].every(Number.isFinite) ||
        f.width <= 0 ||
        f.depth <= 0 ||
        (f.height !== undefined && (!Number.isFinite(f.height) || f.height < 0))
      )
        return "空间要素无效";
      featureIds.add(f.id);
    }
  }

  const entities = new Map<string, string>();
  if (!Array.isArray(document.entities)) return "空间对象引用无效";
  for (const e of document.entities) {
    if (
      !e?.id?.trim() ||
      entities.has(e.id) ||
      !floorIds.has(e.floorId) ||
      !validPoint(e.position) ||
      ![e.width, e.depth, e.height, e.rotation].every(Number.isFinite) ||
      e.width < 0 ||
      e.depth < 0 ||
      e.appearance?.parts?.some(
        (r) =>
          ![r.x, r.z, r.width, r.depth].every(Number.isFinite) ||
          r.width <= 0 ||
          r.depth <= 0,
      ) ||
      e.outline?.some((p) => !validPoint(p))
    )
      return "空间对象引用无效";
    entities.set(e.id, e.floorId);
  }

  const seats = new Set<string>();
  if (!Array.isArray(document.seats)) return "座位身份、坐标或所属对象无效";
  for (const s of document.seats) {
    if (
      !s?.id?.trim() ||
      entities.has(s.id) ||
      seats.has(s.id) ||
      !entities.has(s.entityId) ||
      entities.get(s.entityId) !== s.floorId ||
      !validPoint(s.position) ||
      !Number.isFinite(s.rotation)
    )
      return "座位身份、坐标或所属对象无效";
    seats.add(s.id);
  }
}

// Keep only an isolated query index. External selections may span multiple floors.
export function createViewer(document: VenueDocument) {
  const error = validateVenueDocument(document);
  if (error) throw new RangeError(error);
  const floors = document.floors.map((f) => f.id);
  const index = new Map<string, VenueSeat>();
  for (const s of document.seats) {
    index.set(
      s.id,
      Object.freeze({ ...s, position: Object.freeze({ ...s.position }) }),
    );
  }
  let floorId = floors[0];
  let selection = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((fn) => fn());
  function switchFloor(id: string) {
    if (!floors.includes(id)) throw new RangeError("楼层不存在");
    floorId = id;
    emit();
  }
  return {
    get floorId() {
      return floorId;
    },
    get selection() {
      return [...selection];
    },
    getSeat(id: string): Readonly<VenueSeat> | undefined {
      return index.get(id);
    },
    select(ids: readonly string[]) {
      if (ids.some((id) => !index.has(id))) throw new RangeError("座位不存在");
      selection = new Set(ids);
      emit();
    },
    switchFloor,
    focusSeat(id: string) {
      const seat = index.get(id);
      if (!seat) throw new RangeError("座位不存在");
      switchFloor(seat.floorId);
      return { ...seat.position };
    },
    onChange(fn: () => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    destroy() {
      listeners.clear();
      index.clear();
      selection.clear();
    },
  };
}
