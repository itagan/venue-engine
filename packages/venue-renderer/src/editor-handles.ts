import type { Graphics } from "pixi.js";
import { polygonPoints } from "@itagan/venue-geometry";
import type { DrawShape } from "./shape";

export interface EditorHandleTheme {
  handleStroke?: string;
  vertexFill?: string;
  curveStroke?: string;
  curveFill?: string;
}

/** Draws editor block selection chrome (bounds, rotation knob, polygon vertices, curve handle). */
export function drawBlockSelection(
  g: Graphics,
  o: DrawShape,
  w: number,
  h: number,
  cy: number,
  theme?: EditorHandleTheme,
) {
  const stroke = theme?.handleStroke ?? "#065e58";
  const vertex = theme?.vertexFill ?? "#08776d";
  const curveStroke = theme?.curveStroke ?? "#c4610b";
  const curveFill = theme?.curveFill ?? "#da6813";
  const { b } = o;
  if (o.geometryLocked) return;
  if (o.handle) {
    const { x, y } = o.handle;
    g.moveTo(x - 16, y)
      .lineTo(x, y)
      .stroke({ color: curveStroke, width: 1.6 });
    g.circle(x, y, 7).fill(curveFill).stroke({ color: "white", width: 1.5 });
    g.moveTo(x - 3, y + 1.2)
      .quadraticCurveTo(x, y - 3, x + 3, y + 1.2)
      .stroke({ color: "white", width: 1.5 });
  }
  const y0 = cy - h / 2;
  g.rect(-w / 2, y0, w, h).stroke({ width: 1.7, color: stroke });
  g.moveTo(0, y0)
    .lineTo(0, y0 - 17)
    .stroke({ width: 1.6, color: stroke });
  g.circle(0, y0 - 19, 5)
    .fill("#fff")
    .stroke({ width: 1.7, color: stroke });
  for (const v of polygonPoints(b) || [])
    g.circle(v.x, v.y, 4.4).fill(vertex).stroke({ width: 1.5, color: "white" });
  if (!b.path && !b.boundaryId)
    for (const dx of [-w / 2, w / 2])
      for (const dy of [y0, y0 + h])
        g.rect(dx - 3, dy - 3, 6, 6)
          .fill("white")
          .stroke({ width: 1.5, color: stroke });
}
