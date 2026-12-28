import { transform, type PointXY } from "@itagan/venue-geometry";
import type { Block } from "@itagan/venue-placement";

export interface CurveBendUpdate {
  depth: number;
  layout: "arc" | "linear";
  x: number;
  y: number;
  tooltip: string;
}

/**
 * Compute arc depth, layout mode, and shifted center when bending a drafted row block.
 */
export function computeCurveBend(
  b: Pick<Block, "rotation" | "cols">,
  mid: PointXY,
  p: PointXY,
): CurveBendUpdate {
  const depth = Math.max(
    -200,
    Math.min(
      200,
      Math.round(transform({ x: p.x - mid.x, y: p.y - mid.y }, -b.rotation).y),
    ),
  );
  const shift = transform({ x: 0, y: depth }, b.rotation);
  return {
    depth,
    layout: depth ? "arc" : "linear",
    x: mid.x + shift.x,
    y: mid.y + shift.y,
    tooltip: b.cols + " 座 · 弧深 " + depth + " · 单击或回车确认",
  };
}
