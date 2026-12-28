import type { PointXY } from "./index";

export interface UnderlayCalibrationResult {
  /** Meters per source drawing/pixel unit. */
  metersPerUnit: number;
  /** Calibrated underlay width in meters (0 if `imageSize` omitted). */
  widthMeters: number;
  /** Calibrated underlay depth/height in meters (0 if `imageSize` omitted). */
  depthMeters: number;
  /** Clockwise angle (degrees in [-180, 180]) of segment p1 -> p2. */
  angleDegrees: number;
  /** Euclidean distance between p1 and p2 in source units. */
  pixelDistance: number;
}

/**
 * Compute underlay `metersPerUnit`, physical metric dimensions, and reference
 * segment angle from two reference points and a known real-world distance.
 */
export function calibrateUnderlayScale(
  p1: PointXY,
  p2: PointXY,
  knownMeters: number,
  imageSize?: { width: number; height: number },
): UnderlayCalibrationResult | undefined {
  if (
    !Number.isFinite(p1.x) ||
    !Number.isFinite(p1.y) ||
    !Number.isFinite(p2.x) ||
    !Number.isFinite(p2.y) ||
    !Number.isFinite(knownMeters) ||
    knownMeters <= 0
  ) {
    return undefined;
  }
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const pixelDistance = Math.hypot(dx, dy);
  if (!Number.isFinite(pixelDistance) || pixelDistance <= 1e-6) {
    return undefined;
  }
  const metersPerUnit = knownMeters / pixelDistance;
  const widthMeters =
    imageSize && Number.isFinite(imageSize.width) && imageSize.width > 0
      ? imageSize.width * metersPerUnit
      : 0;
  const depthMeters =
    imageSize && Number.isFinite(imageSize.height) && imageSize.height > 0
      ? imageSize.height * metersPerUnit
      : 0;
  const angleDegrees = (Math.atan2(dy, dx) * 180) / Math.PI;
  return {
    metersPerUnit,
    widthMeters,
    depthMeters,
    angleDegrees,
    pixelDistance,
  };
}
