import { seatInk } from "./seat-ink";
import { isObjectLikeKind } from "@itagan/venue-model/viewer";
import { BitmapText, Container, Graphics, Text } from "pixi.js";
import {
  polygonHolePoints,
  polygonPoints,
  world,
  type PointXY,
} from "@itagan/venue-geometry";
import {
  shouldFlipLabels,
  shouldShowRowLabels,
  type DrawShape,
  type Palette,
} from "./shape";
import {
  DEFAULT_FONT_FAMILY,
  type ViewerLabels,
  type ViewerRenderHooks,
  type ViewerTheme,
} from "./theme";
// Pick a wide interior span so the caption stays inside sloped or concave edges.
function caption(points: PointXY[], height: number) {
  let best = { x: 0, y: 0, w: 0 },
    score = 0;
  for (let i = -8; i <= 8; i++) {
    const y = (height * i) / 20;
    const intersections: number[] = [];
    points.forEach((a, j) => {
      const b = points[(j + 1) % points.length];
      if (a.y > y !== b.y > y)
        intersections.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
    });
    intersections.sort((a, b) => a - b);
    for (let j = 1; j < intersections.length; j += 2) {
      const w = intersections[j] - intersections[j - 1];
      const rating = w * (1 - Math.abs(i) * 0.08);
      if (rating > score) {
        score = rating;
        best = { x: intersections[j] - w / 2, y, w };
      }
    }
  }
  return best;
}
export function seatPath(
  g: Graphics,
  x: number,
  y: number,
  degrees: number,
  size = 14.8,
  radius = 3.6,
  shape: "rounded-rect" | "circle" = "rounded-rect",
) {
  if (shape === "circle") return g.circle(x, y, size / 2);
  if (!degrees)
    return g.roundRect(x - size / 2, y - size / 2, size, size, radius);
  const angle = (degrees * Math.PI) / 180;
  // Build the path in world coordinates to avoid changing Pixi's transform.
  const c = Math.cos(angle),
    s = Math.sin(angle),
    r = size / 2,
    k = r - 3;
  const points: number[] = [];
  for (const [a, b] of [
    [-k, -r],
    [k, -r],
    [r, -k],
    [r, k],
    [k, r],
    [-k, r],
    [-r, k],
    [-r, -k],
  ])
    points.push(x + a * c - b * s, y + a * s + b * c);
  return g.poly(points);
}
function labelWriter(
  group: Container,
  b: DrawShape["b"],
  fontFamily: string,
  skip = false,
) {
  return function label(
    value: string,
    x: number,
    y: number,
    color: string,
    size = 13,
    limit = Infinity,
    seatNumber = false,
  ) {
    if (skip || !value) return;
    // 普通块和分块共用数字字形，避免跨过缩放阈值时逐席生成文字纹理。
    const digits = seatNumber && /^[0-9]+$/.test(value);
    const Label = digits ? BitmapText : Text;
    const t = new Label({
      text: value,
      style: {
        fontFamily,
        fontSize: size,
        fill: color,
        fontWeight: "500",
      },
      ...(digits ? {} : { resolution: 2 }),
    });
    if (shouldFlipLabels(b) && Math.cos((b.rotation * Math.PI) / 180) < 0)
      t.angle = 180;
    t.anchor.set(0.5);
    t.position.set(x, y);
    if (t.width > limit) t.scale.set(Math.max(1, limit) / t.width);
    group.addChild(t);
  };
}

// Ordinary seat numbers can disappear during motion without invalidating the seat surface.
export function paintSeatNumbers(
  o: DrawShape,
  selection: Set<string>,
  colors: ReadonlyMap<string, string>,
  theme?: ViewerTheme,
) {
  const group = new Container();
  const { b } = o;
  const label = labelWriter(group, b, theme?.fontFamily ?? DEFAULT_FONT_FAMILY);
  const fallback =
    b.tint ?? colors.get(b.band) ?? theme?.fallbackColor ?? "#70817c";
  for (const s of o.list) {
    if (s.suppressNumber || selection.has(s.id) || s.companion || s.accessible)
      continue;
    const color = s.tint ?? colors.get(s.band) ?? fallback;
    label(
      String(s.num),
      s.x,
      s.y,
      seatInk(color, theme?.seat?.labelColor),
      8,
      13,
      true,
    );
  }
  return group;
}

export function paintShape(
  o: DrawShape,
  bands: Palette,
  selection: Set<string>,
  showNumbers: boolean,
  joined = false,
  clip?: { x: number; y: number; right: number; bottom: number },
  hideLabels = false,
  reuse?: Container,
  theme?: ViewerTheme,
  labels?: ViewerLabels,
  hooks?: ViewerRenderHooks,
  drawBlockSelection?: (
    g: Graphics,
    o: DrawShape,
    w: number,
    h: number,
    cy: number,
  ) => void,
  showRowLabels = true,
) {
  const { b, w, h, cy, list } = o;
  const seatSize = theme?.seat?.size ?? 14.8;
  const seatRadius = theme?.seat?.radius ?? 3.6;
  const seatShape = theme?.seat?.shape ?? "rounded-rect";
  const fontFamily = theme?.fontFamily ?? DEFAULT_FONT_FAMILY;
  const fallbackColor = theme?.fallbackColor ?? "#70817c";
  const selStroke = theme?.selectionStroke ?? "#132c37";
  const selIcon = theme?.selectionIconColor ?? "#ffffff";
  const noteFill = theme?.noteFill ?? "#ffeb99";
  const noteStroke = theme?.noteStroke ?? "#5b4f29";
  const group = reuse ?? new Container();
  group.position.set(b.x, b.y);
  group.angle = b.rotation;
  // 分块几何与文字未变化时，仅重绘首个 Graphics，保留字形实例。
  const g = reuse
    ? (group.children[0] as Graphics).clear()
    : group.addChild(new Graphics());
  const label = labelWriter(group, b, fontFamily, !!reuse || hideLabels);
  const colors = new Map(bands.map((v) => [v.id, v.color]));
  const color = b.tint ?? colors.get(b.band) ?? fallbackColor;
  const x = -b.w / 2,
    y = -b.h / 2;
  if (isObjectLikeKind(b.kind)) {
    const outline = polygonPoints(b);
    const holes = polygonHolePoints(b);
    const customEntity = hooks?.drawEntity?.({
      entity: b,
      color: b.color,
      width: b.w,
      height: b.h,
      outline,
      holes,
      graphics: g,
    });
    if (customEntity) {
      // Host took ownership of drawing this entity.
    } else if (outline) {
      g.poly(outline.flatMap((p) => [p.x, p.y])).fill(b.color);
      for (const h of holes ?? []) g.poly(h.flatMap((p) => [p.x, p.y])).cut();
    } else if (b.objectType && b.objectType !== "platform") {
      const soft = b.objectType === "zone";
      g.roundRect(x, y, b.w, b.h, b.objectType === "panel" ? 0 : 4).fill({
        color: b.color,
        alpha: soft ? 0.12 : 1,
      });
      if (soft) g.stroke({ color: b.color, width: 1.4 });
      label(
        b.name,
        0,
        0,
        soft ? b.color : "#ffffff",
        Math.min(14, b.h - 4),
        b.w - 6,
      );
    } else if (b.name) {
      const arc = Math.min(20, b.h / 4);
      g.moveTo(x, y)
        .lineTo(-x, y)
        .lineTo(-x, -y - arc)
        .quadraticCurveTo(0, -y + arc, x, -y - arc)
        .closePath()
        .fill(b.color);
      g.moveTo(x + 10, -y - arc - 8)
        .quadraticCurveTo(0, -y + arc - 8, -x - 10, -y - arc - 8)
        .stroke({ width: 2, color: "#75d9c8" });
      label(b.name, 0, -4, "#ffffff", 17, b.w - 12);
    } else g.roundRect(x, y, b.w, b.h, 3).fill(b.color);
  } else if (b.kind === "boundary") {
    const pts = polygonPoints(b);
    const holes = polygonHolePoints(b);
    if (pts) g.poly(pts.flatMap((p) => [p.x, p.y]));
    else g.rect(x, y, b.w, b.h);
    g.fill({ color, alpha: 0.07 });
    if (pts && holes?.length)
      for (const h of holes) g.poly(h.flatMap((p) => [p.x, p.y])).cut();
    if (pts) g.poly(pts.flatMap((p) => [p.x, p.y])).stroke({ color, width: 2 });
    else g.stroke({ color, width: 2 });
    if (pts && holes?.length)
      for (const h of holes)
        g.poly(h.flatMap((p) => [p.x, p.y])).stroke({ color, width: 2 });
    label(b.name, 0, y - 10, color, 12, b.w);
  } else if (b.kind === "standing") {
    const isSelected = selection.has(b.id);
    const pts = polygonPoints(b);
    const holes = polygonHolePoints(b);
    if (pts) g.poly(pts.flatMap((p) => [p.x, p.y]));
    else g.roundRect(x, y, b.w, b.h, 6);
    g.fill({ color, alpha: (isSelected ? 0.28 : 0.17) * (b.opacity ?? 1) });
    if (pts && holes?.length)
      for (const h of holes) g.poly(h.flatMap((p) => [p.x, p.y])).cut();
    const strokeStyle = {
      color: isSelected ? selStroke : color,
      alpha: b.opacity ?? 1,
      width: isSelected ? 3 : 2,
    };
    if (pts) g.poly(pts.flatMap((p) => [p.x, p.y])).stroke(strokeStyle);
    else g.stroke(strokeStyle);
    if (pts && holes?.length)
      for (const h of holes)
        g.poly(h.flatMap((p) => [p.x, p.y])).stroke(strokeStyle);
    const pos = pts ? caption(pts, b.h) : { x: 0, y: 0, w: b.w };
    label(
      b.capacity === undefined
        ? b.name
        : labels?.standingCapacity
          ? labels.standingCapacity(b.name, b.capacity)
          : b.name + " · " + b.capacity,
      pos.x,
      pos.y,
      theme?.standingLabelColor ?? "#203636",
      14,
      pos.w * 0.76,
    );
  } else if (b.kind === "text") {
    g.roundRect(x, y, b.w, b.h, 4)
      .fill({ color: b.color, alpha: 0.07 })
      .stroke({ color: b.color, width: 1, alpha: 0.45 });
    label(b.name, 0, 0, b.color, b.fontSize || 14, b.w - 6);
  } else if (b.kind === "table") {
    if (b.parts?.length) {
      for (const p of b.parts)
        g.roundRect(
          p.x - p.w / 2,
          p.y - p.h / 2,
          p.w,
          p.h,
          Math.min(4, p.w / 2, p.h / 2),
        );
    } else if (b.tableShape === "rect") g.roundRect(x, y, b.w, b.h, 4);
    else g.circle(0, 0, b.w / 2);
    g.fill(theme?.tableFill ?? "#e6eeed").stroke({
      color: theme?.tableStroke ?? "#9eb8b3",
      width: 1,
    });
    const occupied =
      b.parts?.length &&
      list.some((s) => Math.abs(s.y) < 14 && Math.abs(s.x) < b.w / 2);
    label(
      b.name,
      0,
      occupied ? y - 10 : 0,
      theme?.tableLabelColor ?? "#284944",
      12,
      b.w - 6,
    );
  }
  if (!list.length && b.kind === "rows") {
    g.rect(-11, -11, 22, 22).stroke({ width: 1, color: "#95aca8" });
    label(labels?.emptyBlock ?? "-", 0, 0, "#51645c", 10);
  }
  const rows = new Set<string>();
  const companionText = labels?.companion ?? "C";
  for (const s of list) {
    if (clip) {
      const p = world(b, s);
      if (p.x < clip.x || p.x > clip.right || p.y < clip.y || p.y > clip.bottom)
        continue;
    }
    const marked = selection.has(s.id);
    const seatColor = s.tint ?? colors.get(s.band) ?? color;
    const seatAlpha = s.opacity ?? 1;
    const ctx =
      hooks?.drawSeat || hooks?.drawSelection
        ? {
            seat: s,
            selected: marked,
            color: seatColor,
            alpha: seatAlpha,
            showNumber: showNumbers && !s.suppressNumber,
            graphics: g,
          }
        : undefined;
    const customSeat = ctx && hooks?.drawSeat?.(ctx);
    if (!customSeat) {
      seatPath(g, s.x, s.y, s.angle, seatSize, seatRadius, seatShape).fill({
        color: seatColor,
        alpha: seatAlpha,
      });
    }
    if (marked) {
      const customSel = ctx && hooks?.drawSelection?.(ctx);
      if (!customSel) {
        seatPath(
          g,
          s.x,
          s.y,
          s.angle,
          seatSize + 1.2,
          seatRadius,
          seatShape,
        ).stroke({
          color: selStroke,
          width: 2,
        });
        g.moveTo(s.x - 4, s.y)
          .lineTo(s.x - 1, s.y + 3)
          .lineTo(s.x + 4, s.y - 3)
          .stroke({ color: selIcon, width: 2 });
      }
    } else if (!customSeat) {
      if (s.companion) label(companionText, s.x, s.y, "white", 10, 12);
      else if (s.accessible)
        g.circle(s.x, s.y, 3.6).stroke({ color: "white", width: 1.5 });
      else if (showNumbers && !s.suppressNumber)
        label(
          String(s.num),
          s.x,
          s.y,
          seatInk(seatColor, theme?.seat?.labelColor),
          8,
          13,
          true,
        );
    }
    if (s.note && !customSeat)
      g.circle(s.x + 5, s.y - 5, 2.4)
        .fill(noteFill)
        .stroke({ color: noteStroke, width: 0.7 });
    if (s.rowLabel) label(s.rowLabel, s.x, s.y - 10, "#173b3b", 7, 17);
    if (
      b.kind === "rows" &&
      showRowLabels &&
      shouldShowRowLabels(b) &&
      !joined &&
      (!clip || s.columnIndex === 0) &&
      !s.skipRowLabel &&
      !rows.has(s.autoRow)
    ) {
      rows.add(s.autoRow);
      const offset = b.mirrored ? 24 : -24,
        a = b.layout === "fan" ? (s.angle * Math.PI) / 180 : 0;
      const labelY = s.y + offset * Math.sin(a);
      const top = cy - h / 2;
      label(
        s.autoRow,
        s.x + offset * Math.cos(a),
        selection.has(b.id) && Math.abs(labelY - top) < 7 ? top - 8 : labelY,
        theme?.rowLabelColor ?? "#536c70",
        10,
        17,
      );
    }
  }
  if (
    b.kind === "rows" &&
    !(
      (b.layout === "fan" || b.ellipse) &&
      selection.has(b.id) &&
      selection.size === 1
    ) &&
    (!o.chunk || o.chunk.last) &&
    (b.section || ((b.rows ?? 0) > 1 && (b.start !== 1 || !b.letters)))
  )
    label(b.section || b.name, 0, cy + h / 2 + 16, "#496166", 13, w);
  if (
    drawBlockSelection &&
    selection.has(b.id) &&
    b.layout !== "fan" &&
    !b.ellipse
  ) {
    drawBlockSelection(g, o, w, h, cy);
  }
  return group;
}
