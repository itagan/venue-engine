import type { SeatVisualState } from "@itagan/venue-model/seat-state";
import { hexColor } from "./seat-ink";
import type { DrawShape } from "./shape";

// A live key can match the static band. Keep that distinction private to
// projected seats so it never leaks into document data or public hook types.
const visualKey = Symbol();
type VisualKeyState = { disabled?: boolean; [visualKey]?: true };

/** Update only the private projection. Return whether a built-in paint input changed. */
export function applyPlaceVisual(
  target: (DrawShape["list"][number] | DrawShape["b"]) & VisualKeyState,
  baseBand: string,
  visual?: Readonly<SeatVisualState>,
) {
  const colorKey = visual?.colorKey;
  const band = colorKey ?? baseBand;
  const keyed = target.disabled && colorKey !== undefined ? true : undefined;
  const tint =
    visual?.color ??
    (colorKey && hexColor.test(colorKey) ? colorKey : undefined);
  const opacity = Number.isFinite(visual?.alpha)
    ? Math.max(0, Math.min(1, visual!.alpha!))
    : 1;
  if (
    target.band === band &&
    target[visualKey] === keyed &&
    target.tint === tint &&
    (target.opacity ?? 1) === opacity
  )
    return false;
  if (target.disabled) target[visualKey] = keyed;
  target.band = band;
  target.tint = tint;
  target.opacity = opacity;
  return true;
}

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
