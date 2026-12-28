import { constrainDrag } from "./editor-input";
import { local, VenueError, type PointXY } from "@itagan/venue-geometry";
import { align, box, selectionBounds, type Guide } from "./guides";

/** Flat projection, clockwise degrees. No document, DOM or history dependency. */
export type EditObject = PointXY & {
  id: string;
  rotation: number;
  w: number;
  h: number;
  cy?: number;
  locked?: boolean;
};
export type ObjectChange = { ids: string[]; delta: PointXY; degrees: number };
const shape = (o: EditObject) => ({ b: o, w: o.w, h: o.h, cy: o.cy ?? 0 });
const angle = (a: PointXY, b: PointXY) => Math.atan2(a.y - b.y, a.x - b.x);
export function objectAt(items: readonly EditObject[], p: PointXY) {
  for (let i = items.length - 1; i >= 0; i--) {
    const o = items[i],
      q = local(o, p);
    if (Math.abs(q.x) <= o.w / 2 && Math.abs(q.y - (o.cy ?? 0)) <= o.h / 2)
      return o;
  }
}
export function objectHandle(o: EditObject, scale: number) {
  const r = (o.rotation * Math.PI) / 180,
    d = o.h / 2 - (o.cy ?? 0) + 24 / scale;
  return { x: o.x + d * Math.sin(r), y: o.y - d * Math.cos(r) };
}
/** One frozen gesture. Dropping the session cancels it without inverse commands. */
export function objectGesture(
  items: readonly EditObject[],
  selection: readonly string[],
  start: PointXY,
  scale: number,
  add = false,
  references: readonly EditObject[] = [],
) {
  if (!(scale > 0 && Number.isFinite(scale)))
    throw new VenueError("INVALID_ARGUMENT", "视口比例无效");
  const map = new Map(items.map((o) => [o.id, o]));
  if (map.size !== items.length)
    throw new VenueError("CONFLICT", "对象 ID 重复");
  const before = new Set(selection.filter((id) => map.has(id)));
  const primary = map.get([...before][0]);
  const handle =
    primary &&
    ![...before].some((id) => map.get(id)?.locked) &&
    objectHandle(primary, scale);
  const rotating =
    !!handle &&
    Math.hypot(handle.x - start.x, handle.y - start.y) * scale <= 11;
  const hit = rotating ? primary : objectAt(items, start);
  const ids = new Set(before);
  if (hit) {
    if (add && !rotating && ids.has(hit.id)) ids.delete(hit.id);
    else {
      if (!add && !ids.has(hit.id)) ids.clear();
      ids.add(hit.id);
    }
  } else if (!add) ids.clear();
  const sources = items.filter((o) => ids.has(o.id));
  const blocked = sources.some((o) => o.locked);
  const moving = selectionBounds(sources.map(shape));
  const targets = [...items, ...references]
    .filter((o) => !ids.has(o.id))
    .map((o) => selectionBounds([shape(o)]));
  return (p: PointXY, snap = true, lockAxis = false) => {
    const delta = { x: p.x - start.x, y: p.y - start.y };
    const drag = Math.hypot(delta.x, delta.y) * scale >= 3;
    let guides: Guide[] = [],
      change: ObjectChange | undefined;
    const next = new Set(ids);
    const marquee = !hit && drag ? box(start, p) : undefined;
    if (marquee) {
      for (const o of items) if (marquee.contains(o)) next.add(o.id);
    } else if (hit && drag && !blocked && ids.has(hit.id)) {
      let degrees = 0;
      if (rotating) {
        if (Math.hypot(p.x - hit.x, p.y - hit.y) * scale < 4)
          return { ids: [...next], guides, marquee, change, blocked };
        const a = angle(p, hit) - angle(start, hit);
        degrees = (Math.atan2(Math.sin(a), Math.cos(a)) * 180) / Math.PI;
        if (snap) degrees = Math.round(degrees / 15) * 15;
        delta.x = delta.y = 0;
      } else {
        const constrained = constrainDrag(delta.x, delta.y, lockAxis);
        delta.x = constrained.x;
        delta.y = constrained.y;
        if (snap)
          guides = align(
            moving,
            targets,
            delta,
            6 / scale,
            constrained.axis,
          ).guides;
      }
      if (Math.abs(degrees) + Math.abs(delta.x) + Math.abs(delta.y) > 1e-8)
        change = { ids: [...ids], delta, degrees };
    }
    return { ids: [...next], guides, marquee, change, blocked };
  };
}
