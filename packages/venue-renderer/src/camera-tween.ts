export interface CameraState2D {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/** Standard cubic ease-out curve in [0, 1]. */
export function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 3);
}

/**
 * Interpolate between two 2D camera states using world-center and log-scale
 * interpolation so large zoom transitions stay straight without drifting.
 */
export function interpolateCamera2D(
  from: CameraState2D,
  to: CameraState2D,
  progress: number,
  viewportWidth: number,
  viewportHeight: number,
): CameraState2D {
  const eased = easeOutCubic(progress);
  if (eased >= 1) return { ...to };
  if (eased <= 0) return { ...from };

  const safeFromScale = Math.max(0.01, from.scale);
  const safeToScale = Math.max(0.01, to.scale);
  const nextScale = Math.exp(
    Math.log(safeFromScale) +
      (Math.log(safeToScale) - Math.log(safeFromScale)) * eased,
  );

  const fromCx = from.x + viewportWidth / (2 * safeFromScale);
  const fromCy = from.y + viewportHeight / (2 * safeFromScale);
  const toCx = to.x + viewportWidth / (2 * safeToScale);
  const toCy = to.y + viewportHeight / (2 * safeToScale);

  const nextCx = fromCx + (toCx - fromCx) * eased;
  const nextCy = fromCy + (toCy - fromCy) * eased;

  return {
    x: nextCx - viewportWidth / (2 * nextScale),
    y: nextCy - viewportHeight / (2 * nextScale),
    scale: nextScale,
  };
}
