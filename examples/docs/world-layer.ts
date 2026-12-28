// Use inside registerLayer(..., {draw(layer, frame) {...}}).
// The world container already applies origin, zoom and canvas resolution.
export function worldLayerUnits(metersPerUnit: number, frame: {readonly scale:number}) {
  if (!(metersPerUnit>0 && Number.isFinite(metersPerUnit) && frame.scale>0 && Number.isFinite(frame.scale))) throw new RangeError("Invalid layer scale");
  return {
    point(xMeters:number,zMeters:number) {
      return {x:xMeters/metersPerUnit,y:zMeters/metersPerUnit};
    },
    stroke(cssPixels:number) { return cssPixels/frame.scale; },
  };
}
