import { VenueError } from "@itagan/venue-model/viewer";
import type { VenueSeat } from "@itagan/venue-model";
import type { DrawShape } from "./shape";
import type { ViewerLodOptions } from "./theme";

type Pitch = NonNullable<ViewerLodOptions["seatLabelPitch"]>;
type Seat = DrawShape["list"][number];

export function resolvePitch(value?: Pitch) {
  if (value === undefined) return;
  const show = value?.showPx;
  const hide = value?.hidePx === undefined ? show : value.hidePx;
  if (
    !Number.isFinite(show) ||
    !Number.isFinite(hide) ||
    hide <= 0 ||
    hide > show
  )
    throw new VenueError("INVALID_ARGUMENT", "座号座距阈值无效");
  return { show, hide };
}

// Build before splitting the immutable projection: a chunk boundary is not an aisle.
export function indexPitch(
  list: Seat[],
  get: (id: string) => VenueSeat | undefined,
) {
  const rows = new Map<string | number, Map<number, Seat | null>>();

  for (const seat of list) {
    const data = get(seat.id);
    if (!data || data.columnIndex === undefined) continue;
    const row = data.rowIndex ?? seat.autoRow;
    let cols = rows.get(row);
    if (!cols) rows.set(row, (cols = new Map()));
    // An ambiguous column is not a reliable physical neighbour.
    cols.set(data.columnIndex, cols.has(data.columnIndex) ? null : seat);
  }
  for (const cols of rows.values())
    for (const [col, seat] of cols) {
      const prev = cols.get(col - 1);
      if (!prev || !seat || get(seat.id)?.aisleBefore) continue;
      const d = Math.hypot(prev.x - seat.x, prev.y - seat.y);
      if (Number.isFinite(d) && d > 0) {
        prev.numberPitch = Math.min(prev.numberPitch ?? Infinity, d);
        seat.numberPitch = Math.min(seat.numberPitch ?? Infinity, d);
      }
    }
}

export function pitchVisible(
  shape: DrawShape,
  scale: number,
  pitch: NonNullable<ReturnType<typeof resolvePitch>>,
  fallback: number,
) {
  if (shape.pitchScale === scale) return !!shape.hasNumbers;
  let visible = false;
  let changed = false;
  for (const seat of shape.list) {
    const show =
      seat.numberPitch === undefined
        ? scale + 1e-8 >= fallback
        : seat.numberPitch * scale + 1e-8 >=
          (seat.suppressNumber === false ? pitch.hide : pitch.show);
    if (seat.suppressNumber !== !show) changed = true;
    seat.suppressNumber = !show;
    visible ||= show;
  }
  if (changed) shape.pitchRevision = (shape.pitchRevision ?? 0) + 1;
  shape.pitchScale = scale;
  shape.hasNumbers = visible;
  return visible;
}
