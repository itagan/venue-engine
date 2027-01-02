import type { ReadView, VenueEntity } from "@itagan/venue-model";
import { rotate, footprint, bounds, type Solid } from "./solid";

/** Keep output independent of input even for world-space outlines and holes. */
export function solids(e: ReadView<VenueEntity>): Solid[] {
  const parts = e.appearance?.parts;
  if (parts?.length)
    return parts.map((p) => {
      const center = rotate(
        { x: e.position.x + p.x, z: e.position.z + p.z },
        e.position,
        e.rotation,
      );
      const part = {
        ...e,
        outline: undefined,
        position: { ...e.position, ...center },
        width: p.width,
        depth: p.depth,
      };
      return {
        center,
        height: p.height ?? e.height,
        polygon: footprint(part),
        partId: p.id,
      };
    });
  const round =
    !e.outline?.length &&
    e.appearance?.tableShape === "circle" &&
    e.width === e.depth;
  return [
    {
      center: { ...e.position },
      height: e.height,
      radius: round ? e.width / 2 : undefined,
      polygon: e.outline?.length
        ? e.outline.map((p) => ({ ...p }))
        : footprint({
            position: e.position,
            width: e.width,
            depth: e.depth,
            rotation: round ? 0 : e.rotation,
          }),
      ...(e.holes?.length
        ? { holes: e.holes.map((ring) => ring.map((p) => ({ ...p }))) }
        : {}),
    },
  ];
}
export function occupiedBounds(s: Solid) {
  if (s.radius === undefined) return bounds(s.polygon);
  const { x, z } = s.center,
    r = s.radius;
  return { minX: x - r, maxX: x + r, minY: z - r, maxY: z + r };
}
