import { Sprite, Texture } from "pixi.js";
import {
  world,
  rulerTicks,
  pointDistance,
  type PointXY,
} from "@itagan/venue-geometry";
import {
  placeCaptions,
  type Caption,
  type FeatureBox,
  type Size,
  type SpaceItem,
  type Guide,
} from "@itagan/venue-interaction";
import type { DrawShape } from "./shape";
type Mode = "auto" | "full" | "hidden";
export type DraftTools = {
  room: Size;
  features: readonly SpaceItem[];
  selected?: string;
  locked: boolean;
  preset?: Size & { wall?: boolean };
  draw: boolean;
  measure: boolean;
  grid: boolean;
  rulers: boolean;
  names: Mode;
  seats: Mode;
};
export type DraftEvent = { draftId: string; revision: number } & (
  | { type: "select"; id: string }
  | { type: "move"; id: string; rect: FeatureBox }
  | { type: "place" | "draw"; rect: FeatureBox }
);
export type Markup = {
  rect?: FeatureBox;
  guides?: Guide[];
  line?: { a: PointXY; b: PointXY; fixed: boolean };
  hint?: string;
};

export interface DraftingTheme {
  guideColor?: string;
  guideBadgeColor?: string;
  measureColor?: string;
  draftFill?: string;
  draftStroke?: string;
  draftBadgeColor?: string;
  hintColor?: string;
  rulerFill?: string;
  rulerTextColor?: string;
}

/** Screen-space annotations live outside the world transform and never participate in picking. */
export function draftingLayer(
  canvas: HTMLCanvasElement,
  ariaLabel = "二维桌椅编辑画布",
  theme?: DraftingTheme,
) {
  const sprite = new Sprite(),
    image = document.createElement("canvas"),
    ctx = image.getContext("2d")!;
  let texture: Texture | undefined;
  function paint(
    tools: DraftTools,
    shapes: DrawShape[],
    chosen: ReadonlySet<string>,
    view: PointXY,
    zoom: number,
    unit: number,
    marks: Markup,
    compact: boolean,
  ) {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    if (
      image.width !== canvas.width ||
      image.height !== canvas.height ||
      !texture
    ) {
      texture?.destroy(true);
      image.width = canvas.width;
      image.height = canvas.height;
      sprite.texture = texture = Texture.from(image, true);
    }
    sprite.width = width;
    sprite.height = height;
    ctx.setTransform(image.width / width, 0, 0, image.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const ppm = zoom / unit,
      screen = (p: PointXY, k = zoom) => ({
        x: view.x + p.x * k,
        y: view.y + p.y * k,
      });
    function line(a: PointXY, b: PointXY, color: string, size = 1) {
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = size;
      ctx.stroke();
    }
    const badges: { x: number; y: number; w: number; h: number }[] = [];
    function badge(value: string, p: PointXY, color: string) {
      const w = ctx.measureText(value).width + 12;
      const anchor = {
        x: Math.max(
          w / 2 + (tools.rulers ? 34 : 3),
          Math.min(p.x, width - w / 2 - 3),
        ),
        y: Math.max(tools.rulers ? 34 : 10, Math.min(p.y, height - 10)),
      };
      // Keep measurements visible even if the scene is too crowded for every label.
      const alternatives = [-22, 22, -44, 44, -66, 66].flatMap((d) => [
        { x: anchor.x, y: anchor.y + d },
        { x: anchor.x + d, y: anchor.y },
      ]);
      const [free] = placeCaptions(
        [{ ...anchor, text: value, width: w, priority: 0, alternatives }],
        width,
        height,
        1,
        badges,
      );
      const { x, y } = free ?? anchor;
      badges.push({ x: x - w / 2, y: y - 10, w, h: 20 });
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x - w / 2, y - 9, w, 18, 4);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.fillText(value, x, y);
    }
    const ticks = (start: number, len: number) =>
      rulerTicks(-start / ppm, (len - start) / ppm, ppm).filter(
        (t) => t.value >= 0,
      );
    const xs = ticks(view.x, width).filter((t) => t.value <= tools.room.width),
      ys = ticks(view.y, height).filter((t) => t.value <= tools.room.depth);
    if (tools.grid) {
      for (const t of xs)
        if (t.major) {
          const x = view.x + t.value * ppm;
          line(
            { x, y: view.y },
            { x, y: view.y + tools.room.depth * ppm },
            "#507da21f",
          );
        }
      for (const t of ys)
        if (t.major) {
          const y = view.y + t.value * ppm;
          line(
            { x: view.x, y },
            { x: view.x + tools.room.width * ppm, y },
            "#507da21f",
          );
        }
    }
    const labels: Caption[] = [],
      obstacles = [];
    if (tools.rulers)
      obstacles.push(
        { x: 0, y: 0, w: width, h: 23 },
        { x: 0, y: 0, w: 30, h: height },
      );
    for (const { b, list, w, h, cy } of shapes) {
      if (compact && !chosen.has(b.id) && list.length) continue;
      const p = screen(b),
        r = (Math.hypot(w, h) / 2 + Math.abs(cy)) * zoom + 30;
      if (p.x + r < 0 || p.x - r > width || p.y + r < 0 || p.y - r > height)
        continue;
      const selected = chosen.has(b.id) || tools.selected === b.id;
      if (tools.names !== "hidden" && b.name) {
        const text = Array.from(b.name).slice(0, 24).join(""),
          top = { x: p.x, y: p.y - (h * zoom) / 2 - 12 },
          bottom = { x: p.x, y: p.y + (h * zoom) / 2 + 12 };
        const outside = b.kind === "boundary" || b.kind === "rows";
        labels.push({
          ...(outside ? top : p),
          text,
          width: ctx.measureText(text).width + 6,
          full: tools.names === "full",
          priority: selected ? 0 : outside ? 1 : 2,
          alternatives: outside ? [bottom, p] : [top, bottom],
        });
      }
      const showSeats =
        tools.seats === "full" || (tools.seats === "auto" && zoom >= 1.25);
      if (!showSeats && zoom <= 0.45) continue;
      for (const seat of list) {
        const q = screen(world(b, seat));
        if (q.x < 0 || q.x > width || q.y < 0 || q.y > height) continue;
        obstacles.push({
          owner: seat.id,
          x: q.x - 6 * zoom,
          y: q.y - 6 * zoom,
          w: 12 * zoom,
          h: 12 * zoom,
        });
        if (!showSeats) continue;
        const text = String(seat.num);
        labels.push({
          ...q,
          owner: seat.id,
          text,
          width: ctx.measureText(text).width + 4,
          priority: selected ? 1 : 3,
          full: tools.seats === "full",
        });
      }
    }
    const placed = placeCaptions(labels, width, height, 512, obstacles);
    if (marks.line || marks.rect || marks.hint || marks.guides?.length) {
      badges.push(...obstacles);
      for (const { x, y, width: w } of placed)
        badges.push({ x: x - w / 2, y: y - 9, w, h: 18 });
    }
    canvas.dataset.labels = String(placed.length);
    for (const label of placed) {
      ctx.fillStyle = "#fffffff0";
      ctx.fillRect(label.x - label.width / 2, label.y - 7, label.width, 14);
      ctx.fillStyle = label.priority === 0 ? "#1253bd" : "#234557";
      ctx.fillText(label.text, label.x, label.y);
    }
    const rect =
      marks.rect ?? tools.features.find((f) => f.id === tools.selected);
    if (rect) {
      const p = screen(
        { x: rect.x - rect.width / 2, y: rect.z - rect.depth / 2 },
        ppm,
      );
      ctx.fillStyle = theme?.draftFill ?? "#1769ed1c";
      ctx.strokeStyle = theme?.draftStroke ?? "#1769ed";
      ctx.lineWidth = 2;
      ctx.fillRect(p.x, p.y, rect.width * ppm, rect.depth * ppm);
      ctx.strokeRect(p.x, p.y, rect.width * ppm, rect.depth * ppm);
      if (marks.rect)
        badge(
          rect.width + " × " + rect.depth + " m",
          { x: p.x + (rect.width * ppm) / 2, y: p.y - 14 },
          theme?.draftBadgeColor ?? "#165cbb",
        );
    }
    canvas.dataset.guides = String(marks.guides?.length ?? 0);
    for (const g of marks.guides ?? []) {
      const a = screen(g.from),
        b = screen(g.to);
      line(a, b, theme?.guideColor ?? "#df4379", 1.4);
      if (g.gap !== undefined)
        badge(
          Number((g.gap * unit).toFixed(3)) + " m",
          { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          theme?.guideBadgeColor ?? "#a82957",
        );
    }
    let status = marks.hint ?? "";
    if (marks.line) {
      const { a, b } = marks.line,
        A = screen(a, ppm),
        B = screen(b, ppm);
      const distance = pointDistance({ x: a.x, z: a.y }, { x: b.x, z: b.y });
      const measureColor = theme?.measureColor ?? "#00766b";
      line(A, B, measureColor, 2);
      for (const p of [A, B]) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fillStyle = measureColor;
        ctx.fill();
      }
      status = distance + " m";
      badge(
        status,
        { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 - 15 },
        measureColor,
      );
    }
    if (marks.hint)
      badge(
        marks.hint,
        { x: width / 2, y: height - 32 },
        theme?.hintColor ?? "#164879",
      );
    canvas.setAttribute(
      "aria-label",
      ariaLabel + (status ? " · " + status : ""),
    );
    if (tools.rulers) {
      ctx.fillStyle = theme?.rulerFill ?? "#edf3faf5";
      ctx.fillRect(0, 0, width, 23);
      ctx.fillRect(0, 0, 30, height);
      ctx.fillStyle = theme?.rulerTextColor ?? "#49657e";
      for (const t of xs) {
        const x = view.x + t.value * ppm;
        if (x < 32) continue;
        ctx.fillRect(x, t.major ? 16 : 20, 1, t.major ? 7 : 3);
        ctx.fillText(t.label, x, 9);
      }
      for (const t of ys) {
        const y = view.y + t.value * ppm;
        if (y < 26) continue;
        ctx.fillRect(t.major ? 24 : 27, y, t.major ? 6 : 3, 1);
        ctx.fillText(t.label, 12, y);
      }
      ctx.fillText("m", 14, 10);
    }
    texture.source.update();
  }
  return { sprite, paint, destroy: () => texture?.destroy(true) };
}
