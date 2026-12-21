import { bounds } from "@itagan/venue-interaction";
import {
  capacity,
  fanCenter,
  placeFan,
  transform,
  VenueError,
  type Block,
  type Shape,
} from "@itagan/venue-model";
import type { FanSection } from "./editor";

/** Validate parameters for creating a fan-shaped stand section. */
export function validateFanSection(options: FanSection) {
  const { rows, firstRowSeats, angle, x = 0, y = 0 } = options;
  if (
    !Number.isInteger(rows) ||
    rows < 1 ||
    rows > 100 ||
    !Number.isInteger(firstRowSeats) ||
    firstRowSeats < 1 ||
    firstRowSeats > 150 ||
    !Number.isFinite(angle) ||
    angle < 10 ||
    angle > 180 ||
    !Number.isFinite(x) ||
    !Number.isFinite(y)
  )
    throw new VenueError("INVALID_ARGUMENT", "扇形看台参数无效");
  return { rows, firstRowSeats, angle, x, y };
}

/** Compute validated tier row/rise updates for a homogeneous stadium group. */
export function computeTierUpdates(
  blocks: readonly Block[],
  key: "rows" | "rise",
  value: number,
): { updates?: Block[]; error?: string } {
  if (
    !Number.isFinite(value) ||
    (key === "rows"
      ? !Number.isInteger(value) || value < 1 || value > 100
      : value < 0 || value > 10)
  )
    return { error: "排数需为 1–100 的整数，逐排升高范围为 0–10 m" };
  const updates = blocks.map((b) => {
    const next = { ...b, [key]: value };
    if (key === "rows" && b.rows !== value) {
      if (b.layout === "fan") placeFan(next, fanCenter(b), b.rotation);
      else if (!b.ellipse) {
        const d = transform(
          { x: 0, y: ((value - b.rows) * b.step) / 2 },
          b.rotation,
        );
        next.x += d.x;
        next.y += d.y;
      }
    }
    return next;
  });
  if (updates.some((b) => capacity(b) > 15000))
    return { error: "单区超过 15,000 座，请减少排数" };
  return { updates };
}

/** Compute per-group alignment shifts treating linked fills and boundaries as one unit. */
export function computeAlignShifts(
  shapes: readonly Shape[],
  chosen: ReadonlySet<string>,
  axis: "x" | "y",
  edge: "min" | "center" | "max",
): { blocks: Block[]; shift: number }[] {
  const groups = new Map<string, Shape[]>();
  for (const shape of shapes) {
    const key = shape.b.boundaryId || shape.b.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(shape);
  }
  const units = [...groups.values()].filter((group) =>
    group.some((o) => chosen.has(o.b.id)),
  );
  if (units.length < 2) return [];
  const anchor = (items: Shape[]) => {
    const [min, max] = bounds(items)[axis];
    return edge === "min" ? min : edge === "max" ? max : (min + max) / 2;
  };
  const target = anchor(units.flat());
  const shifts: { blocks: Block[]; shift: number }[] = [];
  for (const group of units) {
    const shift = target - anchor(group);
    if (Math.abs(shift) > 1e-8)
      shifts.push({ blocks: group.map((g) => g.b), shift });
  }
  return shifts;
}
