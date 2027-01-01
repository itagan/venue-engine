/**
 * Map a 2D planar rectangle (`x, y, width, depth, rotation`) to ground-plane metric bounds (`x, z, width, depth, rotation`).
 */
export function metricBounds(
  x: number,
  y: number,
  width: number,
  depth: number,
  rotation = 0,
) {
  return { x, z: y, width, depth, rotation };
}
