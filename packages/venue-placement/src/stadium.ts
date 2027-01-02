import { MAX_PARAMETRIC_SEATS } from "@itagan/venue-geometry/rows";
import {
  ovalRow,
  ovalPoint,
  transform,
  VenueError,
  type PointXY,
} from "@itagan/venue-geometry";
import { block, uid, placeFan, capacity, type Block } from "./base";
import { ringTemplate, buildStands, type RingOptions } from "./stands";
export type StadiumOptions = RingOptions & {
  shape: "circle" | "ellipse" | "racetrack";
  length: number;
  width: number;
  aisle: number;
  straight: number;
  tiers: number;
  height: number;
  setback: number;
  rise: number;
};
export function stadiumLayers(
  o: StadiumOptions,
  m: number,
  band: string,
  center: PointXY,
  existing: Block[] = [],
) {
  const { shape, tiers, height, rise, setback, rotation, rows, count } = o;
  if (!["circle", "ellipse", "racetrack"].includes(shape))
    throw new VenueError("INVALID_ARGUMENT", "请选择看台类型");
  if (
    ![
      m,
      tiers,
      height,
      rise,
      setback,
      rotation,
      rows,
      count,
      center.x,
      center.y,
    ].every(Number.isFinite) ||
    m <= 0 ||
    ![tiers, rows, count].every(Number.isInteger) ||
    tiers < 1 ||
    tiers > 5 ||
    rows < 1 ||
    rows > 100 ||
    count < 2 ||
    count > 36 ||
    height <= 0 ||
    rise < 0 ||
    setback < 0
  )
    throw new VenueError("INVALID_ARGUMENT", "请检查楼座与排座参数");
  if (
    shape !== "circle" &&
    (![o.length, o.width, o.aisle, o.straight].every(Number.isFinite) ||
      o.length <= o.width ||
      o.width < 6 ||
      o.aisle < 0 ||
      !Number.isInteger(o.straight) ||
      o.straight < 1 ||
      o.straight > 12 ||
      count < 4 ||
      (shape === "racetrack" && count % 2))
  )
    throw new VenueError(
      "INVALID_ARGUMENT",
      "长轴需大于短轴，跑道弯道分区数须为偶数",
    );
  if (tiers > 1 && height <= rise * (rows - 1))
    throw new VenueError("INVALID_ARGUMENT", "层高需大于本层末排的抬升高度");
  const id = uid();
  const layers: Block[][] = [];
  for (let floor = 0; floor < tiers; floor++) {
    const blocks: Block[] = [];
    const taken = floor ? [] : existing;
    const shift = (floor * setback) / m;
    const a = o.length / (2 * m) + shift,
      b = o.width / (2 * m) + shift,
      g = o.aisle / m;
    const names = new Set(taken.map((v) => v.section || v.name));
    let serial = 1;
    function add(
      x: number,
      y: number,
      turn: number,
      length: number,
      attrs: Partial<Block>,
    ) {
      const cols = Math.floor(length / 19 + 1e-8);
      if (cols < 1 || cols > 150)
        throw new VenueError(
          "INVALID_ARGUMENT",
          "每区首排需容纳 1–150 座，请调整分区数量或通道宽度",
        );
      const pos = transform({ x, y }, rotation);
      while (names.has("看台 " + serial)) serial++;
      const item = block(
        "rows",
        "看台 " + serial++,
        center.x + pos.x,
        center.y + pos.y,
        band,
        {
          rows,
          cols,
          gap: length / cols,
          rotation: (turn + rotation) % 360,
          ...attrs,
        },
      );
      if (item.layout === "fan")
        placeFan(item, { x: item.x, y: item.y }, item.rotation);
      blocks.push(item);
    }
    if (shape === "circle") {
      const { b: template, rotations } = ringTemplate(o, band);
      const length =
        o.cols * template.gap + (shift * template.fanAngle! * Math.PI) / 180;
      template.cols = Math.floor(length / 19);
      if (template.cols > 150)
        throw new VenueError(
          "INVALID_ARGUMENT",
          "上层首排超过 150 座，请减小退距",
        );
      template.gap = length / template.cols;
      blocks.push(...buildStands(template, center, rotations, taken));
    } else if (shape === "ellipse") {
      const span = (Math.PI * 2) / count;
      for (let i = 0; i < count; i++) {
        const start = i * span,
          end = start + span;
        const full = { a, b, start, end };
        const row = ovalRow(full, 0);
        if (row.length < g + 19)
          throw new VenueError(
            "INVALID_ARGUMENT",
            "区间通道过宽，请缩小通道或减少分区",
          );
        const trim = g / (2 * row.length);
        const ellipse = g
          ? {
              a,
              b,
              start: row.at(trim).parameter,
              end: row.at(1 - trim).parameter,
            }
          : full;
        const mid = ovalPoint(ellipse, (ellipse.start + ellipse.end) / 2);
        add(
          mid.x,
          mid.y,
          (-mid.angle * 180) / Math.PI,
          ovalRow(ellipse, 0).length,
          { layout: "ellipse", ellipse },
        );
      }
    } else {
      const half = a - b,
        pitch = (2 * half) / o.straight,
        angle = 360 / count - ((g / b) * 180) / Math.PI;
      if (angle < 10)
        throw new VenueError(
          "INVALID_ARGUMENT",
          "弯道每区需至少 10°，请缩小通道或减少分区",
        );
      for (const side of [1, -1]) {
        for (let i = 0; i < o.straight; i++)
          add(
            side * (-half + pitch * (i + 0.5)),
            side * (b + (rows - 1) * 11),
            side === 1 ? 0 : 180,
            pitch - g,
            { layout: "linear" },
          );
        for (let i = 0; i < count / 2; i++)
          add(
            side * half,
            0,
            (side === 1 ? 0 : 180) - ((i + 0.5) * 360) / count,
            ((angle * Math.PI) / 180) * b,
            { layout: "fan", fanAngle: angle },
          );
      }
    }
    for (const item of blocks) {
      if (capacity(item) > MAX_PARAMETRIC_SEATS)
        throw new VenueError(
          "INVALID_ARGUMENT",
          "单区超过 15,000 座，请减少排数",
        );
      item.stadiumId = id;
      item.rise = rise;
    }
    layers.push(blocks);
  }
  return layers;
}
