import { world, type SpatialBounds } from "@itagan/venue-geometry";
import type { DrawShape } from "./shape";

/** Only immutable viewer projections are split. Keep order and seat references for picking. */
export function splitDrawShape(shape: DrawShape, size: number) {
  const { b, list } = shape;
  if (list.length <= size) return [shape];
  const angle = (b.rotation * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const rows = new Set<string | number>();
  const chunks: DrawShape[] = [];
  // Bound physical extent as well as count. Keep contiguous runs so overlap order is stable.
  for (let start = 0; start < list.length;) {
    const seats: DrawShape["list"] = [];
    const bounds: SpatialBounds = {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };
    const include = (x: number, y: number) => {
      bounds.minX = Math.min(bounds.minX, x);
      bounds.maxX = Math.max(bounds.maxX, x);
      bounds.minY = Math.min(bounds.minY, y);
      bounds.maxY = Math.max(bounds.maxY, y);
    };
    while (start < list.length && seats.length < size) {
      const seat = list[start];
      const x = b.x + (seat.x * c - seat.y * s),
        y = b.y + (seat.x * s + seat.y * c);
      if (
        seats.length &&
        (x - bounds.minX > 384 ||
          bounds.maxX - x > 384 ||
          y - bounds.minY > 384 ||
          bounds.maxY - y > 384)
      )
        break;
      seats.push(seat);
      start++;
      include(x, y);
      const row = seat.rowIndex ?? seat.autoRow;
      seat.skipRowLabel = rows.has(row);
      if (!seat.skipRowLabel) rows.add(row);
    }
    const last = start === list.length;
    if (last && b.section) {
      const p = world(b, { x: 0, y: shape.cy + shape.h / 2 + 16 });
      include(p.x, p.y);
    }
    chunks.push({
      ...shape,
      list: seats,
      chunk: { key: Symbol(), bounds, last },
    });
  }
  return chunks;
}
