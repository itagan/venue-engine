import type {
  VenueDocumentView,
  VenueSeat,
  ReadView,
} from "@itagan/venue-model";

export interface SeatPitchStats {
  /** Minimum horizontal spacing in metres. */
  min: number;
  /** Median of the independent adjacent pairs, in metres. */
  median: number;
  sampleCount: number;
}

/** Compute on demand, without mutating the document or retaining an index. */
export function getSeatPitchStats(
  document: Pick<VenueDocumentView, "seats">,
  options: { floorId?: string; entityId?: string } = {},
): SeatPitchStats | undefined {
  // Most documents store whole rows in column order. Only sort a private
  // row when a column goes backwards; never reorder the source document.
  type Row = { seats: ReadView<VenueSeat>[]; unordered: boolean };
  const entities = new Map<string, Map<string | number, Row>>();
  let previous: ReadView<VenueSeat> | undefined;
  let row: Row | undefined;
  for (const seat of document.seats) {
    const { columnIndex: col, floorId, entityId } = seat;
    if (
      col === undefined ||
      !Number.isSafeInteger(col) ||
      (options.floorId !== undefined && floorId !== options.floorId) ||
      (options.entityId !== undefined && entityId !== options.entityId)
    )
      continue;
    const key = seat.rowIndex ?? seat.autoRow ?? seat.rowLabel;
    if (
      !row ||
      !previous ||
      previous.entityId !== entityId ||
      (previous.rowIndex ?? previous.autoRow ?? previous.rowLabel) !== key
    ) {
      let rows = entities.get(entityId);
      if (!rows) entities.set(entityId, (rows = new Map()));
      row = rows.get(key);
      if (!row) rows.set(key, (row = { seats: [], unordered: false }));
    }
    const list = row.seats;
    if (list.length && list[list.length - 1].columnIndex! > col)
      row.unordered = true;
    list.push(seat);
    previous = seat;
  }
  const samples: number[] = [];
  let uniform = true;
  for (const rows of entities.values())
    for (const { seats, unordered } of rows.values()) {
      if (unordered) seats.sort((a, b) => a.columnIndex! - b.columnIndex!);
      for (let i = 1; i < seats.length; i++) {
        const left = seats[i - 1],
          seat = seats[i];
        // A duplicate column invalidates the intervals on both sides.
        if (
          seat.columnIndex! - left.columnIndex! !== 1 ||
          seats[i - 2]?.columnIndex === left.columnIndex ||
          seats[i + 1]?.columnIndex === seat.columnIndex ||
          seat.aisleBefore ||
          left.floorId !== seat.floorId
        )
          continue;
        const d = Math.hypot(
          left.position.x - seat.position.x,
          left.position.z - seat.position.z,
        );
        if (d > 0 && Number.isFinite(d)) {
          if (samples.length && d !== samples[0]) uniform = false;
          samples.push(d);
        }
      }
    }
  const n = samples.length;
  if (!n) return;
  if (!uniform) samples.sort((a, b) => a - b);
  const k = n >> 1;
  return {
    min: samples[0],
    median:
      n % 2 ? samples[k] : samples[k - 1] + (samples[k] - samples[k - 1]) / 2,
    sampleCount: n,
  };
}
