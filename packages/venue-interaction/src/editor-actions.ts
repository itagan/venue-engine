import { local, world, type Point } from "@itagan/venue-geometry";
import type { Block, Shape } from "@itagan/venue-placement";
import { box } from "./guides";

/**
 * Sweep a brush segment across shapes and populate `touched` seat markers.
 * Pure helper extracted from `editor.ts` to keep the gesture controller concise.
 */
export function sweepBrushSegment(
  shapes: readonly Shape[],
  from: Point,
  to: Point,
  brushMode: string,
  touched: Map<string, Point & { angle: number }>,
): number {
  for (const { b, list, w, h, cy } of shapes) {
    if (!list.length) continue;
    const a = local(b, from);
    const z = local(b, to);
    if (
      Math.min(a.x, z.x) > w / 2 ||
      Math.max(a.x, z.x) < -w / 2 ||
      Math.min(a.y, z.y) > cy + h / 2 ||
      Math.max(a.y, z.y) < cy - h / 2
    ) {
      continue;
    }
    const rows = new Set<string>();
    const dx = z.x - a.x;
    const dy = z.y - a.y;
    for (const s of list) {
      const ratio = Math.max(
        0,
        Math.min(
          1,
          ((s.x - a.x) * dx + (s.y - a.y) * dy) / (dx * dx + dy * dy || 1),
        ),
      );
      if (Math.hypot(s.x - a.x - ratio * dx, s.y - a.y - ratio * dy) > 9) {
        continue;
      }
      if (brushMode === "seat") {
        touched.set(s.id, { ...world(b, s), angle: b.rotation + s.angle });
      } else {
        rows.add(s.key.split("-")[0]);
      }
    }
    if (rows.size) {
      for (const s of list) {
        if (brushMode === "block" || rows.has(s.key.split("-")[0])) {
          touched.set(s.id, { ...world(b, s), angle: b.rotation + s.angle });
        }
      }
    }
  }
  return touched.size;
}

/**
 * Collect block or seat IDs inside a marquee box and merge with base selection.
 */
export function selectIdsInBox(
  shapes: readonly Shape[],
  from: Point,
  to: Point,
  tool: string,
  base: readonly string[],
): string[] {
  const rect = box(from, to);
  const hits = shapes.flatMap(({ b, list }) =>
    tool === "seat"
      ? list.filter((s) => rect.contains(world(b, s))).map((s) => s.id)
      : rect.contains(b)
        ? [b.id]
        : [],
  );
  return [...new Set([...base, ...hits])];
}

/**
 * Update a draft block pose from a live shape drag (reuses `applyDraftShape` semantics).
 */
export function isBlockLike(value: Block | undefined): value is Block {
  return value !== undefined;
}

/**
 * Constrain a measurement endpoint along the dominant horizontal or vertical axis.
 */
export function lockMeasureAxis(from: Point, to: Point): Point {
  return Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)
    ? { x: to.x, y: from.y }
    : { x: from.x, y: to.y };
}
