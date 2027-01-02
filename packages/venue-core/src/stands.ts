import { selectionBounds } from "@itagan/venue-interaction";
import {
  buildStands,
  ringTemplate,
  stadiumLayers,
  type RingOptions,
  type StadiumOptions,
} from "@itagan/venue-placement";
import {
  capacity,
  MAX_PARAMETRIC_SEATS,
  fanCenter,
  placeFan,
  transform,
  uid,
  VenueError,
  type Block,
  type Kind,
  type Plan,
  type PointXY,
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
  if (updates.some((b) => capacity(b) > MAX_PARAMETRIC_SEATS))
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
    const [min, max] = selectionBounds(items)[axis];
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

export interface StandActionDeps {
  getPlan: () => Plan;
  getArea: () => Plan["areas"][number];
  getAreaIndex: () => number;
  getBand: () => string;
  getSelected: () => Block[];
  getCurrent: () => Block | undefined;
  make: (kind: Kind, p: PointXY) => Block;
  add: (b: Block) => void;
  edit: (fn: () => void) => void;
  choose: () => void;
  select: (ids: string[]) => void;
  notify: (message: string) => void;
  safePlacement: (blocks: Block[], upper?: Block[][]) => boolean;
  unique: (name: string, items: { name: string }[], i?: number) => string;
}

/** Build fan section, tier, stadium, and ring stand operations for `createEditor`. */
export function createStandActions(deps: StandActionDeps) {
  function insertStands(blocks: Block[]) {
    deps.edit(() => {
      deps.getArea().blocks.push(...blocks);
      deps.choose();
      deps.select([blocks[blocks.length - 1].id]);
    });
  }

  function createFanSection(options: FanSection) {
    const { rows, firstRowSeats, angle, x, y } = validateFanSection(options);
    const b = deps.make("rows", { x, y });
    b.layout = "fan";
    b.fanAngle = angle;
    b.rows = rows;
    b.cols = firstRowSeats;
    if (capacity(b) > MAX_PARAMETRIC_SEATS)
      throw new VenueError("INVALID_ARGUMENT", "单组最多 15,000 座");
    deps.add(b);
    return b.id;
  }

  function changeTier(key: "rows" | "rise", value: number) {
    const blocks = deps.getSelected();
    if (
      !blocks[0]?.stadiumId ||
      !blocks.every((b) => b.stadiumId === blocks[0].stadiumId)
    )
      return;
    const { updates, error } = computeTierUpdates(blocks, key, value);
    if (error || !updates) return deps.notify(error!);
    deps.edit(() => blocks.forEach((b, i) => Object.assign(b, updates[i])));
  }

  function createStadium(options: StadiumOptions, center: PointXY) {
    const plan = deps.getPlan();
    const area = deps.getArea();
    const layers = stadiumLayers(
      options,
      plan.metersPerUnit,
      deps.getBand(),
      center,
      area.blocks,
    );
    if (!deps.safePlacement(layers[0], layers.slice(1)))
      throw new VenueError("CONFLICT", "周围空间不足，请更换位置");
    deps.edit(() => {
      const [base, ...upper] = layers;
      area.blocks.push(...base);
      upper.forEach((blocks, i) => {
        const name = i + 2 + " 层楼座";
        plan.areas.splice(deps.getAreaIndex() + 1 + i, 0, {
          id: uid(),
          name: plan.areas.some((a) => a.name === name)
            ? deps.unique(name, plan.areas)
            : name,
          elevation: Number(
            (area.elevation + (i + 1) * options.height).toFixed(3),
          ),
          blocks,
        });
      });
      deps.choose();
      deps.select([base[base.length - 1].id]);
    });
  }

  function createRing(options: RingOptions, center: PointXY) {
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y))
      throw new VenueError("INVALID_ARGUMENT", "圆心无效");
    const { b, rotations } = ringTemplate(options, deps.getBand());
    const blocks = buildStands(b, center, rotations, deps.getArea().blocks);
    if (!deps.safePlacement(blocks))
      throw new VenueError("CONFLICT", "周围空间不足，请更换位置");
    insertStands(blocks);
  }

  function appendFan(direction: 1 | -1, spacing = 0) {
    const b = deps.getCurrent();
    if (
      !b ||
      b.layout !== "fan" ||
      !Number.isFinite(spacing) ||
      spacing < 0 ||
      spacing > 180
    )
      throw new VenueError(
        "INVALID_ARGUMENT",
        "请选择扇形看台，间隔范围为 0° 至 180°",
      );
    insertStands(
      buildStands(
        b,
        fanCenter(b),
        [b.rotation + direction * ((b.fanAngle ?? 90) + spacing)],
        deps.getArea().blocks,
      ),
    );
  }

  return {
    createFanSection,
    changeTier,
    createStadium,
    createRing,
    appendFan,
  };
}
