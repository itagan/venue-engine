export type {
  MarkerCellTest,
  RecordAtPoint as MarkerRecord,
} from "./marker-index";
import {
  createVisualChannel,
  diffValues,
  copyChanges,
} from "./visual-snapshot";
import {
  createMarkerIndex,
  type MarkerCellTest,
  type RecordAtPoint,
} from "./marker-index";
import { VenueError, visibleEntities } from "./viewer";
import type { VenueDocumentView } from "./scene";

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

function copyMarker(marker: VenueMarker): VenueMarker {
  return {
    ...marker,
    anchor: { ...marker.anchor },
    offset: marker.offset && { ...marker.offset },
  };
}

const compactHeight = 16;

export interface MarkerStyle {
  background?: string;
  color?: string;
}

export interface MarkerOptions {
  limit?: number;
  gap?: number;
  avoidOverlap?: boolean;
  /** Auto uses a tight on-seat badge before flipping. Explicit offsets take precedence. */
  seatPlacement?: "auto" | "compact" | "stack";
  labelMode?: "canvas" | "external";
  /** Optional CSS font used when measuring label bounds (e.g. `"600 11px system-ui, sans-serif"`). */
  font?: string;
  styles?: Record<string, MarkerStyle>;
}

export interface ProjectedMarker {
  id: string;
  label: string;
  /** Label box **center** X coordinate in CSS pixels (not top-left). */
  x: number;
  /** Label box **center** Y coordinate in CSS pixels (not top-left). */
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

function invalid(message: string): never {
  throw new VenueError("INVALID_ARGUMENT", message);
}

/** Sparse annotations have an independent ID space and never alter the scene or seat state. */
export function createMarkerStore(
  doc: VenueDocumentView,
  seat: (id: string) => VenueDocumentView["seats"][number] | undefined,
  entities: ReadonlyMap<
    string,
    VenueDocumentView["entities"][number]
  > = new Map(doc.entities.map((e) => [e.id, e])),
) {
  const visible = new Set(visibleEntities(doc).map((e) => e.id));
  const floors = new Map(doc.floors.map((f) => [f.id, f.elevation]));
  const unit = doc.presentation?.metersPerUnit ?? 0.03;
  const index = createMarkerIndex();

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
      sequence: 0,
      slot: 0,
      x: point.x,
      y: point.y ?? floors.get(point.floorId)!,
      z: point.z,
      floorId: point.floorId,
      anchor: { ...a },
      offset: m.offset && { ...m.offset },
    };
  }

  function update(
    changes: Iterable<readonly [string, VenueMarker | null]>,
    replace = false,
    frame?: MarkerViewport,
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
    function affects(m?: RecordAtPoint) {
      if (!m) return false;
      if (!frame) return true;
      if (frame.floorId !== m.floorId) return false;
      const x = frame.originX + (m.x / unit) * frame.scale;
      const y = frame.originY + (m.z / unit) * frame.scale;
      return (
        x >= -1e-6 &&
        y >= -1e-6 &&
        x <= frame.width + 1e-6 &&
        y <= frame.height + 1e-6
      );
    }
    if (replace) index.clear();
    let dirty = replace;
    for (const [id, m] of pending) {
      dirty ||= affects(index.get(id)) || affects(m);
      index.put(id, m);
    }
    return dirty;
  }

  function project(
    v: Omit<MarkerViewport, "floorId"> & { floorId?: string },
    options: MarkerOptions,
    measure: (text: string) => number,
    projectPoint?: (
      point: Readonly<RecordAtPoint>,
    ) => { x: number; y: number; scale: number } | undefined,
    intersects?: MarkerCellTest,
  ) {
    const list = index.query(
      v,
      unit,
      projectPoint ? (intersects ?? (() => true)) : undefined,
    );
    const result: ProjectedMarker[] = [];
    const gap = options.gap ?? 4;
    const stride = 22 + gap;
    // Only the current and adjacent horizontal bands can collide.
    const bands = new Map<number, ProjectedMarker[]>();
    function free(x: number, y: number, width: number, height: number) {
      const band = Math.floor(y / stride);
      for (const i of [band - 1, band, band + 1]) {
        const row = bands.get(i);
        if (
          row?.some(
            (p) =>
              Math.abs(p.x - x) < (p.width + width) / 2 + gap &&
              Math.abs(p.y - y) < (p.height + height) / 2 + gap,
          )
        )
          return false;
      }
      return true;
    }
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
      const textWidth = Math.ceil(measure(m.label));
      const mode =
        m.anchor.kind === "seat" && !m.offset
          ? (options.seatPlacement ?? "auto")
          : "stack";
      const above = cy + (m.offset?.y ?? -24);
      const candidates: [number, boolean][] = [];
      if (mode !== "compact") candidates.push([above, false]);
      if (mode !== "stack") candidates.push([cy, true]);
      if (mode === "stack")
        candidates.push(
          [cy + 24, false],
          [above - stride, false],
          [cy + 24 + stride, false],
        );
      let x = 0,
        width = 0,
        height = 0;
      const hit = candidates.find(([y, compact]) => {
        height = compact ? compactHeight : 22;
        width = Math.min(
          v.width,
          compact ? Math.max(compactHeight, textWidth + 4) : textWidth + 16,
        );
        x = Math.max(
          width / 2,
          Math.min(v.width - width / 2, cx + (m.offset?.x ?? 0)),
        );
        return (
          y >= height / 2 &&
          y <= v.height - height / 2 &&
          (options.avoidOverlap === false || free(x, y, width, height))
        );
      });
      if (!hit) continue;
      const [y] = hit;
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
      if (options.avoidOverlap !== false) {
        const band = Math.floor(y / stride);
        let row = bands.get(band);
        if (!row) bands.set(band, (row = []));
        row.push(result[result.length - 1]);
      }
    }
    return result;
  }

  return {
    update,
    project,
    anchor(id: string) {
      const a = index.get(id)?.anchor;
      return a && { ...a };
    },
    clear() {
      index.clear();
      entities = new Map();
      visible.clear();
    },
  };
}

export type SceneTarget =
  | { kind: "marker"; id: string; anchor: MarkerAnchor }
  | { kind: "seat"; id: string; entityId: string }
  | { kind: "entity"; id: string; entityKind?: string; partId?: string };

/** Single dispatch per tap. Geometry is resolved lazily after testing the last visible marker frame. */
export function createSceneInteraction(
  check: () => void,
  anchor: (id: string) => MarkerAnchor | undefined,
) {
  const targets = new Set<(target: SceneTarget) => void>();
  const pins = new Set<(id: string) => void>();
  // Snapshot only interactive bounds. A host may mutate its own projected array.
  const rows = new Map<number, ProjectedMarker[]>();
  function frame(items: readonly ProjectedMarker[] = []) {
    rows.clear();
    for (const m of items) {
      if (!m.interactive) continue;
      const copy = { ...m };
      const last = Math.floor((m.y + m.height / 2) / 32);
      if (
        !Number.isSafeInteger(last) ||
        !Number.isSafeInteger(Math.floor((m.y - m.height / 2) / 32))
      )
        invalid("标记命中位置无效");
      for (
        let row = Math.floor((m.y - m.height / 2) / 32);
        row <= last;
        row++
      ) {
        let list = rows.get(row);
        if (!list) rows.set(row, (list = []));
        list.push(copy);
      }
    }
  }
  function markerAt(x: number, y: number) {
    check();
    return rows
      .get(Math.floor(y / 32))
      ?.find(
        (m) =>
          Math.abs(m.x - x) <= m.width / 2 && Math.abs(m.y - y) <= m.height / 2,
      );
  }
  function pickMarker(x: number, y: number) {
    return markerAt(x, y)?.id;
  }
  function resolve(
    x: number,
    y: number,
    geometry: () => SceneTarget | undefined,
  ): SceneTarget | undefined {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const marker = markerAt(x, y);
    const a = marker && anchor(marker.id);
    if (!marker || !a) return geometry();
    // At overview scale the compact badge may span more than one row.
    // The geometry picker ranks expanded seat targets by actual distance.
    if (marker.height === compactHeight && a.kind === "seat") {
      const nearest = geometry();
      if (nearest?.kind === "seat" && nearest.id !== a.id) return nearest;
    }
    return { kind: "marker", id: marker.id, anchor: a };
  }
  function dispatch(hit?: SceneTarget) {
    if (hit) {
      if (hit.kind === "marker")
        for (const fn of [...pins]) if (pins.has(fn)) fn(hit.id);
      for (const fn of [...targets]) if (targets.has(fn)) fn(hit);
    }
    return hit;
  }
  function subscribe<T>(set: Set<T>, fn: T) {
    check();
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }
  return {
    frame,
    resolve,
    dispatch,
    clear() {
      frame();
      pins.clear();
      targets.clear();
    },
    api: {
      pickMarker,
      onPickMarker: (fn: (id: string) => void) => subscribe(pins, fn),
      onPickTarget: (fn: (target: SceneTarget) => void) =>
        subscribe(targets, fn),
    },
  };
}

/** Stable-ID patches preserve insertion order. Change priority to reorder existing markers. */
export function diffMarkers(
  previous: ReadonlyMap<string, VenueMarker>,
  next: ReadonlyMap<string, VenueMarker>,
): Array<[string, VenueMarker | null]> {
  return diffValues(previous, next, sameMarker);
}

function sameMarker(old: VenueMarker, m: VenueMarker) {
  if (old === m) return true;
  const a = old.anchor,
    b = m.anchor;
  const sameAnchor =
    a?.kind === "point"
      ? b.kind === "point" &&
        a.x === b.x &&
        a.z === b.z &&
        a.y === b.y &&
        a.floorId === b.floorId
      : a && b.kind !== "point" && a.kind === b.kind && a.id === b.id;
  return !(
    !sameAnchor ||
    m.id !== old.id ||
    m.label !== old.label ||
    m.priority !== old.priority ||
    m.style !== old.style ||
    m.interactive !== old.interactive ||
    m.minScale !== old.minScale ||
    m.maxScale !== old.maxScale ||
    m.offset?.x !== old.offset?.x ||
    m.offset?.y !== old.offset?.y
  );
}

/**
 * Stateful marker snapshot synchronizer for 2D and 3D viewers exposing `patchMarkers`.
 * Computes minimal diffs via `diffMarkers` and avoids emitting empty patches.
 */
export function createMarkerSync(target: {
  patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>): void;
}) {
  return createMarkerChannel(target);
}

export function createMarkerChannel(
  target: Parameters<typeof createMarkerSync>[0],
  accept?: (id: string, value: VenueMarker) => boolean,
) {
  return createVisualChannel<VenueMarker>(
    copyMarker,
    sameMarker,
    (changes) => target.patchMarkers(copyChanges(changes, copyMarker)),
    undefined,
    accept,
  );
}

export interface SceneFocusPoint {
  x: number;
  y: number;
  target: SceneTarget;
}

/** First arrow starts at the nearest visible centre. Subsequent moves favour straight rows. */
export function findSceneFocus(
  width: number,
  height: number,
  from: SceneFocusPoint | undefined,
  key: string,
  visit: (offer: (x: number, y: number, target: SceneTarget) => void) => void,
): SceneFocusPoint | undefined {
  let best: SceneFocusPoint | undefined;
  let score = Infinity;
  visit((x, y, target) => {
    if (x < 0 || y < 0 || x > width || y > height) return;
    if (
      from &&
      target.kind === from.target.kind &&
      target.id === from.target.id
    ) {
      if (key === "current") best = { x, y, target };
      return;
    }
    if (key === "current") return;
    const dx = x - (from?.x ?? width / 2),
      dy = y - (from?.y ?? height / 2);
    const ahead =
      key === "ArrowLeft"
        ? -dx
        : key === "ArrowRight"
          ? dx
          : key === "ArrowUp"
            ? -dy
            : dy;
    if (from && ahead < 0.01) return;
    const cross = key === "ArrowLeft" || key === "ArrowRight" ? dy : dx;
    const cost = dx * dx + dy * dy + (from ? 3 * cross * cross : 0);
    if (cost < score) {
      score = cost;
      best = { x, y, target };
    }
  });
  return best ?? (key === "current" ? undefined : from);
}
