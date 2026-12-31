import type { SeatVisualState } from "@itagan/venue-model/seat-state";
import { hexColor } from "./seat-ink";
import type { DrawShape } from "./shape";
import { visualKey, type VisualKeyState } from "./seat-appearance";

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
