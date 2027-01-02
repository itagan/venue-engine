import { local, shapeBounds } from "@itagan/venue-geometry";
import type { VenueDocumentView, Position3 } from "@itagan/venue-model";
import { VenueError, visibleEntities } from "@itagan/venue-model/viewer";
import type { DrawShape } from "./shape";
import type { EntityRegistry } from "./entity-registry";

// Positions are authoritative. No row generation, ID allocation or editor state.
export function projectDocument(
  doc: VenueDocumentView,
  entityRegistry?: EntityRegistry,
  showRowLabels = true,
) {
  const scale = doc.presentation?.metersPerUnit ?? 0.03;
  if (!Number.isFinite(scale) || scale <= 0)
    throw new VenueError("INVALID_ARGUMENT", "展示比例无效");
  const point = (p: Position3) => ({ x: p.x / scale, y: p.z / scale });
  const floors = new Map(doc.floors.map((f) => [f.id, [] as DrawShape[]]));
  const entities = new Map<string, DrawShape>();
  const layerMap = new Map(doc.layers?.map((l) => [l.id, l]) ?? []);
  const orderedEntities = doc.layers?.length
    ? visibleEntities(doc)
        .map((e, index) => ({
          e,
          index,
          z: e.layerId ? (layerMap.get(e.layerId)?.zIndex ?? 0) : 0,
        }))
        .sort((a, b) => a.z - b.z || a.index - b.index)
        .map((x) => x.e)
    : doc.entities;
  for (const e of orderedEntities) {
    validateRegistration(e, entityRegistry);
    const v = e.appearance;
    const b: DrawShape["b"] = {
      ...point(e.position),
      id: e.id,
      kind: e.kind,
      name: e.kind === "text" ? (v?.caption ?? e.name) : e.name,
      rotation: e.rotation,
      w: e.width / scale,
      h: e.depth / scale,
      capacity: e.capacity,
      band: e.styleId ?? "",
      color: v?.color ?? "#193c40",
      tableShape: v?.tableShape,
      parts: v?.parts?.map((r) => ({
        x: r.x / scale,
        y: r.z / scale,
        w: r.width / scale,
        h: r.depth / scale,
      })),
      objectType: v?.objectType ?? v?.symbol,
      get pickable() {
        return (
          e.spatial?.pickable ?? entityRegistry?.get(e.kind)?.defaultPickable
        );
      },
      fontSize: v?.fontSize,
      mirrored: v?.mirrored,
      section: v?.caption ?? e.section,
      layout: v?.fan ? "fan" : undefined,
      stadiumId: v?.stadium ? e.id : undefined,
      flipLabels: !!(v?.stadium || v?.fan),
      showRowLabels: showRowLabels && !v?.stadium,
    };
    // Outlines already include mirroring. Invert it before normalizing to local units.
    if (e.outline?.length) {
      if (b.w <= 0 || b.h <= 0 || e.outline.length < 3)
        throw new VenueError("INVALID_ARGUMENT", "空间轮廓无效");
      const toNormalized = (p: Position3) => {
        const q = local(b, point(p));
        return { x: (q.x / b.w) * (b.mirrored ? -1 : 1), y: q.y / b.h };
      };
      b.polygon = e.outline.map(toNormalized);
      if (e.holes?.length)
        b.holes = e.holes.map((ring) => ring.map(toNormalized));
    }
    const shape: DrawShape = {
      b,
      w: b.w,
      h: b.h,
      cy: 0,
      joined: v?.joined,
      list: [],
    };
    entities.set(e.id, shape);
    floors.get(e.floorId)!.push(shape);
  }
  let previous: DrawShape | undefined,
    cos = 1,
    sin = 0;
  let allSeats = true;
  for (const s of doc.seats) {
    const shape = entities.get(s.entityId);
    if (!shape) {
      allSeats = false;
      continue;
    }
    const { b } = shape;
    if (previous !== shape) {
      previous = shape;
      const a = (-b.rotation * Math.PI) / 180;
      cos = Math.cos(a);
      sin = Math.sin(a);
    }
    const x = s.position.x / scale - b.x,
      z = s.position.z / scale - b.y;
    const projected: DrawShape["list"][number] = {
      x: x * cos - z * sin,
      y: x * sin + z * cos,
      id: s.id,
      key: s.id,
      angle: s.rotation - b.rotation,
      band: s.styleId ?? b.band,
      num: s.seatLabel,
      autoRow: s.autoRow ?? s.rowLabel,
      rowLabel:
        (s.customRowLabel ??
        (s.autoRow !== undefined && s.autoRow !== s.rowLabel))
          ? s.rowLabel
          : undefined,
      rowIndex: s.rowIndex,
      columnIndex: s.columnIndex ?? 0,
      skipRowLabel: undefined,
      accessible: s.accessible,
      companion: s.companion,
      note: s.hasNote,
    };
    if (s.disabled !== undefined) projected.disabled = s.disabled;
    if (s.tags !== undefined) projected.tags = Object.freeze(s.tags.slice());
    shape.list.push(projected);
  }
  for (const shape of entities.values())
    Object.assign(shape, shapeBounds(shape.b, shape.list));
  return { floors, scale, allSeats };
}

export function validateRegistration(
  e: VenueDocumentView["entities"][number],
  registry?: EntityRegistry,
) {
  const spec = registry?.get(e.kind);
  if (!spec) return;
  const error =
    spec.version !== undefined && spec.version !== e.extension?.version
      ? "实体扩展版本不匹配"
      : spec.validate?.(e);
  if (error)
    throw new VenueError("EXTENSION_INVALID", error, { entityId: e.id });
}
