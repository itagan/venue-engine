import type { VenueDocument, VenueSeat } from "@itagan/venue-model";

export interface SeatPitchStats {
  /** Minimum horizontal spacing in metres. */
  min: number;
  /** Median of the independent adjacent pairs, in metres. */
  median: number;
  sampleCount: number;
}

/** Compute on demand, without sorting or retaining the input seats. */
export function getSeatPitchStats(
  document: Pick<VenueDocument, "seats">,
  options: { floorId?: string; entityId?: string } = {},
): SeatPitchStats | undefined {
  type Row = Map<number, VenueSeat | null>;
  const entities = new Map<string, Map<string | number, Row>>();
  for (const seat of document.seats) {
    const { columnIndex: col, floorId, entityId } = seat;
    if (
      col === undefined ||
      !Number.isSafeInteger(col) ||
      (options.floorId !== undefined && floorId !== options.floorId) ||
      (options.entityId !== undefined && entityId !== options.entityId)
    )
      continue;
    // Entity IDs are unique across a VenueDocument. Rows may arrive out of order.
    let rows = entities.get(entityId);
    if (!rows) entities.set(entityId, (rows = new Map()));
    const key = seat.rowIndex ?? seat.autoRow ?? seat.rowLabel;
    let row = rows.get(key);
    if (!row) rows.set(key, (row = new Map()));
    row.set(col, row.has(col) ? null : seat);
  }
  const samples: number[] = [];
  for (const rows of entities.values())
    for (const row of rows.values())
      for (const [col, seat] of row) {
        const left = row.get(col - 1);
        if (!seat || seat.aisleBefore || !left || left.floorId !== seat.floorId)
          continue;
        const d = Math.hypot(
          left.position.x - seat.position.x,
          left.position.z - seat.position.z,
        );
        if (d > 0 && Number.isFinite(d)) samples.push(d);
      }
  const n = samples.length;
  if (!n) return;
  samples.sort((a, b) => a - b);
  const k = n >> 1;
  return {
    min: samples[0],
    median:
      n % 2 ? samples[k] : samples[k - 1] + (samples[k] - samples[k - 1]) / 2,
    sampleCount: n,
  };
}
