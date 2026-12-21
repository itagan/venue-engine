import { VenueError, visibleEntities } from "./viewer";
import type { VenueDocument } from "./scene";

export type MarkerAnchor =
  | { kind: "seat"; id: string }
  | { kind: "entity"; id: string }
  | { kind: "point"; floorId: string; x: number; y?: number; z: number };

/** Anchor coordinates are metres. Offsets and label bounds are CSS pixels. */
export interface VenueMarker {
  id: string;
  anchor: MarkerAnchor;
  label: string;
  style?: string;
  priority?: number;
  minScale?: number;
  maxScale?: number;
  offset?: { x: number; y: number };
  interactive?: boolean;
}

export interface MarkerStyle {
  background?: string;
  color?: string;
}

export interface MarkerOptions {
  limit?: number;
  gap?: number;
  avoidOverlap?: boolean;
  labelMode?: "canvas" | "external";
  styles?: Record<string, MarkerStyle>;
}

export interface ProjectedMarker {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  background: string;
  color: string;
  interactive: boolean;
}

export interface MarkerViewport {
  floorId: string;
  width: number;
  height: number;
  scale: number;
  originX: number;
  originY: number;
}

type RecordAtPoint = VenueMarker & {
  floorId: string;
  x: number;
  y?: number;
  z: number;
};

function invalid(message: string): never {
  throw new VenueError("INVALID_ARGUMENT", message);
}

/** Sparse annotations have an independent ID space and never alter the scene or seat state. */
export function createMarkerStore(
  doc: VenueDocument,
  seat: (id: string) => VenueDocument["seats"][number] | undefined,
) {
  const visible = new Set(visibleEntities(doc).map((e) => e.id));
  const entities = new Map(doc.entities.map((e) => [e.id, e]));
  const floors = new Set(doc.floors.map((f) => f.id));
  const unit = doc.presentation?.metersPerUnit ?? 0.03;
  const records = new Map<string, RecordAtPoint>();
  const byFloor = new Map<string, Map<string, RecordAtPoint>>();
  const ordered = new Map<string | undefined, RecordAtPoint[]>();

  function resolve(m: VenueMarker): RecordAtPoint | undefined {
    const a = m?.anchor;
    if (
      !a ||
      typeof m.label !== "string" ||
      !m.label.trim() ||
      /[\n\r]/.test(m.label) ||
      !Number.isFinite(m.priority ?? 0) ||
      !Number.isFinite(m.minScale ?? 0) ||
      (m.minScale ?? 0) < 0 ||
      (m.maxScale !== undefined &&
        (!Number.isFinite(m.maxScale) || m.maxScale < (m.minScale ?? 0))) ||
      (m.offset !== undefined &&
        (!m.offset ||
          !Number.isFinite(m.offset.x) ||
          !Number.isFinite(m.offset.y))) ||
      (m.interactive !== undefined && typeof m.interactive !== "boolean") ||
      (m.style !== undefined && typeof m.style !== "string")
    )
      invalid("标记属性无效");
    let point: { floorId: string; x: number; y?: number; z: number };
    if (a.kind === "point") {
      if (
        !floors.has(a.floorId) ||
        !Number.isFinite(a.x) ||
        !Number.isFinite(a.y ?? 0) ||
        !Number.isFinite(a.z)
      )
        invalid("标记楼层或坐标无效");
      point = a;
    } else {
      const s = a.kind === "seat" ? seat(a.id) : undefined;
      const entity = entities.get(
        a.kind === "entity" ? a.id : (s?.entityId ?? ""),
      );
      if (!entity) invalid("标记锚点不存在");
      if (!visible.has(entity.id)) return;
      const { x, y, z } = (s ?? entity).position;
      point = { floorId: entity.floorId, x, y, z };
    }
    return {
      ...m,
      x: point.x,
      y: point.y ?? doc.floors.find((f) => f.id === point.floorId)?.elevation,
      z: point.z,
      floorId: point.floorId,
      anchor: { ...a },
      offset: m.offset && { ...m.offset },
    };
  }

  function update(
    changes: Iterable<readonly [string, VenueMarker | null]>,
    replace = false,
  ) {
    // Validate the full batch before mutating either the records or the floor cache.
    const pending = new Map<string, RecordAtPoint | undefined>();
    for (const [id, m] of changes) {
      if (
        typeof id !== "string" ||
        !id.trim() ||
        pending.has(id) ||
        (m !== null && m?.id !== id)
      )
        invalid("标记 ID 无效、重复或不匹配");
      pending.set(id, m === null ? undefined : resolve(m));
    }
    if (replace) {
      records.clear();
      byFloor.clear();
      ordered.clear();
    }
    ordered.delete(undefined);
    for (const [id, m] of pending) {
      const old = records.get(id);
      if (old) {
        ordered.delete(old.floorId);
        if (old.floorId !== m?.floorId) byFloor.get(old.floorId)?.delete(id);
      }
      if (m) {
        records.set(id, m);
        let group = byFloor.get(m.floorId);
        if (!group) byFloor.set(m.floorId, (group = new Map()));
        group.set(id, m);
        ordered.delete(m.floorId);
      } else records.delete(id);
    }
  }

  function project(
    v: Omit<MarkerViewport, "floorId"> & { floorId?: string },
    options: MarkerOptions,
    measure: (text: string) => number,
    projectPoint?: (
      point: Readonly<RecordAtPoint>,
    ) => { x: number; y: number; scale: number } | undefined,
  ) {
    let list = ordered.get(v.floorId);
    if (!list) {
      list =
        v.floorId === undefined
          ? [...records.values()]
          : [...(byFloor.get(v.floorId)?.values() ?? [])];
      list.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
      ordered.set(v.floorId, list);
    }
    const result: ProjectedMarker[] = [];
    const gap = options.gap ?? 4;
    for (const m of list) {
      if (result.length >= (options.limit ?? 100)) break;
      const point = projectPoint
        ? projectPoint(m)
        : {
            x: v.originX + (m.x / unit) * v.scale,
            y: v.originY + (m.z / unit) * v.scale,
            scale: v.scale,
          };
      if (
        !point ||
        point.scale < (m.minScale ?? 0) ||
        point.scale > (m.maxScale ?? Infinity)
      )
        continue;
      // Normalize subpixel roundoff before edge and collision comparisons.
      const cx = Math.round(point.x * 1e6) / 1e6;
      const cy = Math.round(point.y * 1e6) / 1e6;
      if (cx < 0 || cx > v.width || cy < 0 || cy > v.height) continue;
      const width = Math.min(v.width, Math.ceil(measure(m.label)) + 16);
      const height = 22;
      const x = Math.max(
        width / 2,
        Math.min(v.width - width / 2, cx + (m.offset?.x ?? 0)),
      );
      const above = cy + (m.offset?.y ?? -24);
      const candidates = [
        above,
        cy + 24,
        above - height - gap,
        cy + 24 + height + gap,
      ];
      const y = candidates.find(
        (y) =>
          y >= height / 2 &&
          y <= v.height - height / 2 &&
          (options.avoidOverlap === false ||
            !result.some(
              (p) =>
                Math.abs(p.x - x) < (p.width + width) / 2 + gap &&
                Math.abs(p.y - y) < height + gap,
            )),
      );
      if (y === undefined) continue;
      const style = options.styles?.[m.style ?? "default"];
      result.push({
        id: m.id,
        label: m.label,
        x,
        y,
        width,
        height,
        background:
          style?.background ?? options.styles?.default?.background ?? "#1769ed",
        color: style?.color ?? options.styles?.default?.color ?? "#ffffff",
        interactive: m.interactive === true,
      });
    }
    return result;
  }

  return {
    update,
    project,
    clear() {
      records.clear();
      byFloor.clear();
      ordered.clear();
      entities.clear();
      visible.clear();
    },
  };
}
