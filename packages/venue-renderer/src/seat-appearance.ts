import type { DrawShape } from "./shape";

// A live key can match the static band. Keep that distinction private to
// projected seats so it never leaks into document data or public hook types.
export const visualKey = Symbol();
export type VisualKeyState = { disabled?: boolean; [visualKey]?: true };

/** Resolve against the current palette at paint time, including atlas replay. */
export function seatFill(
  seat: DrawShape["list"][number] & VisualKeyState,
  colors: ReadonlyMap<string, string>,
  disabledColor?: string,
) {
  const disabled = seat.disabled ? disabledColor : undefined;
  return (
    seat.tint ??
    (seat[visualKey]
      ? (colors.get(seat.band) ?? disabled)
      : (disabled ?? colors.get(seat.band)))
  );
}

/** Local diagonal endpoints, rotated with the seat. */
export function seatStrike(
  x: number,
  y: number,
  degrees: number,
  size: number,
) {
  const angle = (degrees * Math.PI) / 180;
  const span = size * 0.27;
  const dx = span * (Math.cos(angle) + Math.sin(angle));
  const dy = span * (Math.sin(angle) - Math.cos(angle));
  return [x - dx, y - dy, x + dx, y + dy] as const;
}
