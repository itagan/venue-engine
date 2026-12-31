import { VenueError } from "@itagan/venue-geometry";
import type { Container } from "pixi.js";
import type { DrawShape } from "./shape";

const roles = [
  "autoRow",
  "rowLabel",
  "section",
  "seatNumber",
  "companion",
] as const;
export type TextRole = (typeof roles)[number];
export interface TextStyle {
  mode?: "builtin" | "external" | "hidden";
  fontSize?: number;
  weight?: 400 | 500 | 600 | 700;
  color?: string;
  rotation?: "auto" | "screen" | "block" | "seat";
  /** Additional block-local drawing units, before mirroring. */
  offset?: { x: number; y: number };
}
export type TextInput = Readonly<{
  role: TextRole;
  entityId: string;
  seatId?: string;
  defaultText: string;
}>;
export type TextFormatter = (input: TextInput) => string | undefined | null;
export type ProjectedText = TextInput &
  Readonly<{
    key: string;
    text: string;
    x: number;
    y: number;
    rotationDeg: number;
    fontSizePx: number;
    maxWidthPx: number;
    color: string;
    weight: number;
    fontFamily: string;
  }>;
export interface TextProjectionOptions {
  roles?: readonly TextRole[];
  limit?: number;
}
export interface TextInvalidation {
  seatIds?: readonly string[];
  entityIds?: readonly string[];
}
type Styles = Partial<Record<TextRole, TextStyle>>;
export function mergeText(base: Styles | undefined, next: Styles) {
  const result = { ...base };
  for (const key of Object.keys(next) as TextRole[]) {
    const style = next[key];
    if (!style) continue;
    const { mode, rotation, fontSize, weight, offset } = style;
    if (
      !roles.includes(key) ||
      (fontSize !== undefined &&
        !(Number.isFinite(fontSize) && fontSize > 0)) ||
      (weight !== undefined && ![400, 500, 600, 700].includes(weight)) ||
      (mode !== undefined &&
        !["builtin", "external", "hidden"].includes(mode)) ||
      (rotation !== undefined &&
        !["auto", "screen", "block", "seat"].includes(rotation)) ||
      (offset !== undefined &&
        (!Number.isFinite(offset?.x) || !Number.isFinite(offset?.y)))
    )
      throw new VenueError("INVALID_ARGUMENT", "文字样式无效 " + key);
    result[key] = {
      ...base?.[key],
      ...style,
      ...(offset && { offset: { ...offset } }),
    };
  }
  return result;
}

export function textMargin(styles?: Styles) {
  let extra = 0;
  if (styles)
    for (const style of Object.values(styles)) {
      const d = style?.offset;
      extra = Math.max(
        extra,
        (d ? Math.hypot(d.x, d.y) : 0) + (style?.fontSize ?? 0),
      );
    }
  return extra;
}

// Only formatted chunks need a memo. Entries retire with the detail cache.
export function memoText(format: TextFormatter, report: (e: unknown) => void) {
  const values = new Map<string, { source: string; value: string }>();
  function resolve(
    role: TextRole,
    entityId: string,
    seatId: string | undefined,
    source: string,
  ) {
    const key = role + (seatId ?? "");
    const previous = values.get(key);
    if (previous?.source === source) return previous.value;
    let value = source;
    try {
      const result = format({ role, entityId, seatId, defaultText: source });
      if (result === null) value = "";
      else if (typeof result === "string") value = result;
    } catch (error) {
      report(error);
    }
    values.set(key, { source, value });
    return value;
  }
  return Object.assign(resolve, {
    forget(id: string) {
      for (const role of roles)
        if (role !== "section") values.delete(role + id);
    },
  });
}
export type FormatRun = ReturnType<typeof memoText>;

// Local coordinates belong to the node that wrote the glyph. The optional
// number container can be hidden or transferred across raster density changes.
export type LocalText = Omit<
  ProjectedText,
  "key" | "fontSizePx" | "maxWidthPx"
> & { size: number; limit: number };
// Resolve once for either sink. The built-in fast path allocates no per-label records.
export function layoutText(
  b: DrawShape["b"],
  fontFamily: string,
  flip: boolean,
  skip: boolean,
  styles: Styles | undefined,
  format: FormatRun | undefined,
  external: (item: LocalText) => void,
  builtin: (
    value: string,
    x: number,
    y: number,
    color: string,
    size: number,
    limit: number,
    role: TextRole | "title" | undefined,
    weight: number,
    angle: number,
  ) => void,
) {
  return function label(
    value: string,
    x: number,
    y: number,
    color: string,
    size = 13,
    limit = Infinity,
    role?: TextRole | "title",
    seat?: DrawShape["list"][number],
  ) {
    if (skip || !value) return;
    let angle = flip ? 180 : 0,
      weight = 500;
    if (role && role !== "title") {
      const style = styles?.[role];
      if (style?.mode === "hidden") return;
      const defaultText = value;
      if (format) {
        value = format(role, b.id, seat?.id, value);
        if (!value) return;
      }
      if (style) {
        size = style.fontSize ?? size;
        color = style.color ?? color;
        weight = style.weight ?? weight;
        if (style.offset) {
          x += style.offset.x * (b.mirrored ? -1 : 1);
          y += style.offset.y;
        }
        if (style.rotation && style.rotation !== "auto")
          angle =
            style.rotation === "screen"
              ? -b.rotation
              : style.rotation === "seat"
                ? (seat?.angle ?? 0)
                : 0;
        if (style.mode === "external") {
          external({
            role,
            defaultText,
            entityId: b.id,
            seatId: seat?.id,
            text: value,
            x,
            y,
            color,
            size,
            limit,
            rotationDeg: angle,
            weight,
            fontFamily,
          });
          return;
        }
      }
    }
    builtin(value, x, y, color, size, limit, role, weight, angle);
  };
}
export function resetText(node: Container) {
  externalText.delete(node);
}
const externalText = new WeakMap<Container, LocalText[]>();
export function recordText(node: Container, item: LocalText) {
  let list = externalText.get(node);
  if (!list) externalText.set(node, (list = []));
  list.push(item);
}

type Entry = {
  shape: DrawShape;
  node: Container;
  numbers?: Container;
  format?: FormatRun;
  textDirty?: boolean;
};
export function createTextSurface(
  layer: Container,
  cache: Map<string | symbol, Entry>,
  getBlocks: () => readonly DrawShape[],
) {
  const listeners = new Set<() => void>();
  let closed = false;
  let floor: string | undefined;
  return function bind(
    frame: () =>
      | {
          floor: string;
          x: number;
          y: number;
          scale: number;
          width: number;
          height: number;
        }
      | undefined,
    refresh: () => void,
    report: (e: unknown) => void,
    owner?: (id: string) => DrawShape | undefined,
  ) {
    return {
      commit(id: string) {
        floor = id;
        if (listeners.size)
          for (const fn of [...listeners])
            if (listeners.has(fn))
              try {
                fn();
              } catch (error) {
                report(error);
              }
      },
      dispose() {
        closed = true;
        listeners.clear();
      },
      api: {
        onTextChange(fn: () => void) {
          if (!closed) listeners.add(fn);
          return () => {
            listeners.delete(fn);
          };
        },
        invalidateText(target?: TextInvalidation) {
          if (closed) return;
          const seats = target?.seatIds?.length
            ? new Set(target.seatIds)
            : undefined;
          const entities = target?.entityIds?.length
            ? new Set(target.entityIds)
            : undefined;
          if (target && !seats && !entities) return;
          let dirty = false;
          // The Viewer already indexes the owning chunk. The editor has
          // mutable shapes, so only it needs the fallback scan.
          if (owner && seats)
            for (const id of seats) {
              const o = owner(id);
              const entry = o && cache.get(o.chunk?.key ?? o.b.id);
              if (entry) {
                entry.format?.forget(id);
                dirty = entry.textDirty = true;
              }
            }
          if (!target || entities || !owner)
            for (const entry of cache.values()) {
              const { shape } = entry;
              if (!target || entities?.has(shape.b.id)) {
                entry.format = undefined;
                dirty = entry.textDirty = true;
              } else if (!owner && seats)
                for (const seat of shape.list) {
                  if (seats.has(seat.id)) {
                    entry.format?.forget(seat.id);
                    dirty = entry.textDirty = true;
                  }
                }
            }
          if (dirty) refresh();
        },
        projectTextLabels(options: TextProjectionOptions = {}) {
          const items: ProjectedText[] = [];
          const f = !closed && layer.visible && layer.renderable && frame();
          const limit = Number.isFinite(options.limit)
            ? Math.max(0, Math.floor(options.limit!))
            : 120;
          if (f && f.floor === floor)
            for (const o of getBlocks()) {
              const entry = cache.get(o.chunk?.key ?? o.b.id);
              if (!entry?.node.visible) continue;
              const node = entry.node;
              const angle = node.rotation,
                c = Math.cos(angle),
                s = Math.sin(angle);
              for (const group of [node, entry.numbers]) {
                if (!group?.visible) continue;
                const labels = externalText.get(group);
                if (!labels) continue;
                for (const label of labels) {
                  if (options.roles && !options.roles.includes(label.role))
                    continue;

                  const x =
                    f.x + (node.x + c * label.x - s * label.y) * f.scale;
                  const y =
                    f.y + (node.y + s * label.x + c * label.y) * f.scale;
                  const rotationDeg = node.angle + label.rotationDeg;
                  const rad = (rotationDeg * Math.PI) / 180,
                    dx = (Math.abs(Math.cos(rad)) * f.scale) / 2,
                    dy = (Math.abs(Math.sin(rad)) * f.scale) / 2;
                  const rx = dx * label.limit + dy * label.size,
                    ry = dy * label.limit + dx * label.size;
                  if (
                    x < -rx ||
                    y < -ry ||
                    x > f.width + rx ||
                    y > f.height + ry
                  )
                    continue;
                  if (items.length >= limit) return { items, truncated: true };
                  const { size, limit: width, ...data } = label;
                  items.push({
                    ...data,
                    key: JSON.stringify([
                      f.floor,
                      label.entityId,
                      label.role,
                      label.seatId,
                    ]),
                    x,
                    y,
                    rotationDeg,
                    fontSizePx: size * f.scale,
                    maxWidthPx: width * f.scale,
                  });
                }
              }
            }
          return { items, truncated: false };
        },
      },
    };
  };
}
