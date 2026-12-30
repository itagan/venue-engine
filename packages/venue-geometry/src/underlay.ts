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
    ![p1.x, p1.y, p2.x, p2.y, knownMeters].every(Number.isFinite) ||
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
  const dimension = (size = 0) =>
    Number.isFinite(size) && size > 0 ? size * metersPerUnit : 0;
  const angleDegrees = (Math.atan2(dy, dx) * 180) / Math.PI;
  return {
    metersPerUnit,
    widthMeters: dimension(imageSize?.width),
    depthMeters: dimension(imageSize?.height),
    angleDegrees,
    pixelDistance,
  };
}
