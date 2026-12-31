import { recordText, layoutText, type FormatRun } from "./text";
import { seatInk } from "./seat-ink";
import { seatFill, seatStrike } from "./seat-appearance";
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
// Sweep horizontal strips in block-local units. Each edge blocks its entire
// projection across the caption height, even when a small hole lies above
// or below the center line. A zero-height strip keeps legacy point anchors.
function caption(points: PointXY[], height: number, holes?: PointXY[][]) {
  const rings = [points, ...(holes ?? [])];
  for (const pad of holes?.length ? [11, 7] : [0]) {
    const best = { x: 0, y: 0, w: 0, size: pad === 7 ? 8 : 14 };
    let score = 0;
    for (let i = -8; i <= 8; i++) {
      const y = (height * i) / 20;
      const edges: [number, number, boolean][] = [];
      for (const ring of rings)
        ring.forEach((a, j) => {
          const b = ring[(j + 1) % ring.length];
          const crosses = a.y > y !== b.y > y;
          if (
            !crosses &&
            (!pad ||
              Math.min(a.y, b.y) > y + pad ||
              Math.max(a.y, b.y) < y - pad)
          )
            return;
          const at = (v: number) =>
            a.x +
            (b.x - a.x) * Math.max(0, Math.min(1, (v - a.y) / (b.y - a.y)));
          const x1 = a.y === b.y ? a.x : at(y - pad),
            x2 = a.y === b.y ? b.x : at(y + pad);
          edges.push([Math.min(x1, x2), Math.max(x1, x2), crosses]);
        });
      edges.sort((a, b) => a[0] - b[0]);
      let inside = false,
        right = -Infinity;
      for (const [start, end, crosses] of edges) {
        if (inside && start > right) {
          const w = start - right;
          const rating = w * (1 - Math.abs(i) * 0.08);
          if (rating > score) {
            score = rating;
            best.x = right + w / 2;
            best.y = y;
            best.w = w;
          }
        }
        if (crosses) inside = !inside;
        right = Math.max(right, end);
      }
    }
    if (!pad || best.w >= 14) return best;
  }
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
// Track just the short labels that can benefit. The group owns the glyphs,
// so destruction and content changes do not leave a secondary texture cache.
const scalable = new WeakMap<Container, { min: number; max: number }>();
export function refineLabels(group: Container, density: number) {
  for (const child of group.children) {
    const cap = scalable.get(child);
    if (!cap) continue;
    const t = child as Text;
    const next = Math.max(cap.min, Math.min(cap.max, density));
    if (t.resolution !== next) t.resolution = next;
  }
}

export function labelWriter(
  group: Container,
  b: DrawShape["b"],
  fontFamily: string,
  skip = false,
  sharpTitles = false,
  theme?: ViewerTheme,
  format?: FormatRun,
  density = 4,
) {
  const flip =
    shouldFlipLabels(b) && Math.cos((b.rotation * Math.PI) / 180) < 0;
  return layoutText(
    b,
    fontFamily,
    flip,
    skip,
    theme?.text,
    format,
    (item) => recordText(group, item),
    (value, x, y, color, size, limit, role, weight, angle) => {
      // 普通块和分块共用数字字形，避免跨过缩放阈值时逐席生成文字纹理。
      const digits =
        (role === "seatNumber" || role === "autoRow" || role === "rowLabel") &&
        /^[0-9]+$/.test(value);
      const Label = digits ? BitmapText : Text;
      const t = new Label({
        text: value,
        style: {
          fontFamily,
          fontSize: size,
          fill: color,
          fontWeight: String(weight) as "400" | "500" | "600" | "700",
        },
        ...(digits ? {} : { resolution: 2 }),
      });
      if (angle) t.angle = angle;
      t.anchor.set(0.5);
      t.position.set(x, y);
      const width = t.width;
      // Check unscaled height so fitting cannot admit very large custom fonts.
      const height = digits ? 0 : t.height;
      if (width > limit) {
        const fit = Math.max(1, limit) / width;
        // Width fitting can shrink even a tall strip below the fallback size.
        if (
          role === "title" &&
          b.kind === "standing" &&
          b.holes?.length &&
          size * fit < 8
        ) {
          t.destroy();
          return;
        }
        t.scale.set(fit);
      }
      // Numeric BitmapText already shares Pixi's 100px glyph atlas. Bound
      // supersampling for free-form labels before fitting them to the seat.
      if (
        !digits &&
        role &&
        role !== "title" &&
        width <= (role === "section" ? 160 : 64) &&
        height <= (role === "section" ? 28 : 20)
      ) {
        if (role === "seatNumber") t.resolution = 4;
        else {
          const min = role === "section" ? 3 : 4,
            max = width > 80 ? 6 : 12;
          scalable.set(t, { min, max });
          t.resolution = Math.max(min, Math.min(max, density));
        }
      } else if (
        sharpTitles &&
        role === "title" &&
        width <= 160 &&
        t.height <= 28
      )
        t.resolution = 3;
      group.addChild(t);
    },
  );
}

export function writeAutoRow(
  label: ReturnType<typeof labelWriter>,
  o: DrawShape,
  s: DrawShape["list"][number],
  theme?: ViewerTheme,
  selected = false,
) {
  const { b } = o;
  const offset = b.mirrored ? 24 : -24,
    a = b.layout === "fan" ? (s.angle * Math.PI) / 180 : 0;
  const labelY = s.y + offset * Math.sin(a);
  const top = o.cy - o.h / 2;
  label(
    s.autoRow,
    s.x + offset * Math.cos(a),
    selected && Math.abs(labelY - top) < 7 ? top - 8 : labelY,
    theme?.rowLabelColor ?? "#536c70",
    10,
    17,
    "autoRow",
    s,
  );
}

export function hasSection({ b, chunk }: DrawShape) {
  return (
    b.kind === "rows" &&
    (!chunk || chunk.last) &&
    !!(b.section || ((b.rows ?? 0) > 1 && (b.start !== 1 || !b.letters)))
  );
}
export function writeSection(
  label: ReturnType<typeof labelWriter>,
  { b, cy, h, w }: DrawShape,
) {
  label(b.section || b.name, 0, cy + h / 2 + 16, "#496166", 13, w, "section");
}

// Ordinary seat numbers can disappear during motion without invalidating the seat surface.
export function paintSeatNumbers(
  o: DrawShape,
  selection: Set<string>,
  colors: ReadonlyMap<string, string>,
  theme?: ViewerTheme,
  format?: FormatRun,
) {
  const group = new Container();
  const { b } = o;
  const label = labelWriter(
    group,
    b,
    theme?.fontFamily ?? DEFAULT_FONT_FAMILY,
    false,
    false,
    theme,
    format,
  );
  const fallback =
    b.tint ?? colors.get(b.band) ?? theme?.fallbackColor ?? "#70817c";
  const disabledColor = theme?.seat?.disabled?.color;
  for (const s of o.list) {
    if (s.suppressNumber || selection.has(s.id) || s.companion || s.accessible)
      continue;
    const color = seatFill(s, colors, disabledColor) ?? fallback;
    label(
      String(s.num),
      s.x,
      s.y,
      seatInk(color, theme?.seat?.labelColor),
      8,
      13,
      "seatNumber",
      s,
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
  sharpTitles = false,
  format?: FormatRun,
  density = 4,
) {
  const { b, w, h, cy, list } = o;
  const seatSize = theme?.seat?.size ?? 14.8;
  const seatRadius = theme?.seat?.radius ?? 3.6;
  const seatShape = theme?.seat?.shape ?? "rounded-rect";
  const fontFamily = theme?.fontFamily ?? DEFAULT_FONT_FAMILY;
  const fallbackColor = theme?.fallbackColor ?? "#70817c";
  const selStroke = theme?.selectionStroke ?? "#132c37";
  const selIcon = theme?.selectionIconColor ?? "#ffffff";
  const disabledStyle = theme?.seat?.disabled;
  const noteFill = theme?.noteFill ?? "#ffeb99";
  const noteStroke = theme?.noteStroke ?? "#5b4f29";
  const group = reuse ?? new Container();
  group.position.set(b.x, b.y);
  group.angle = b.rotation;
  // 分块几何与文字未变化时，仅重绘首个 Graphics，保留字形实例。
  const g = reuse
    ? (group.children[0] as Graphics).clear()
    : group.addChild(new Graphics());
  // Small compact fallback runs can share the sprite batch. Avoid compiling
  // a separate Graphics program mid-transition for a section caption.
  if (sharpTitles && o.chunk && list.length <= 16 && !hooks && !selection.size)
    g.context.batchMode = "batch";
  const label = labelWriter(
    group,
    b,
    fontFamily,
    !!reuse || hideLabels,
    sharpTitles,
    theme,
    format,
    density,
  );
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
      g.poly(outline).fill(b.color);
      for (const h of holes ?? []) g.poly(h).cut();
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
        "title",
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
      label(b.name, 0, -4, "#ffffff", 17, b.w - 12, "title");
    } else g.roundRect(x, y, b.w, b.h, 3).fill(b.color);
  } else if (b.kind === "boundary") {
    const pts = polygonPoints(b);
    const holes = polygonHolePoints(b);
    if (pts) g.poly(pts);
    else g.rect(x, y, b.w, b.h);
    g.fill({ color, alpha: 0.07 });
    if (pts && holes) for (const h of holes) g.poly(h).cut();
    if (pts) g.poly(pts).stroke({ color, width: 2 });
    else g.stroke({ color, width: 2 });
    if (pts && holes)
      for (const h of holes) g.poly(h).stroke({ color, width: 2 });
    label(b.name, 0, y - 10, color, 12, b.w);
  } else if (b.kind === "standing") {
    const isSelected = selection.has(b.id);
    const pts = polygonPoints(b);
    const holes = polygonHolePoints(b);
    if (pts) g.poly(pts);
    else g.roundRect(x, y, b.w, b.h, 6);
    g.fill({ color, alpha: (isSelected ? 0.28 : 0.17) * (b.opacity ?? 1) });
    if (pts && holes) for (const h of holes) g.poly(h).cut();
    const strokeStyle = {
      color: isSelected ? selStroke : color,
      alpha: b.opacity ?? 1,
      width: isSelected ? 3 : 2,
    };
    if (pts) g.poly(pts).stroke(strokeStyle);
    else g.stroke(strokeStyle);
    if (pts && holes) for (const h of holes) g.poly(h).stroke(strokeStyle);
    const pos = pts
      ? caption(pts, b.h, holes)
      : { x: 0, y: 0, w: b.w, size: 14 };
    if (pos)
      label(
        b.capacity === undefined
          ? b.name
          : labels?.standingCapacity
            ? labels.standingCapacity(b.name, b.capacity)
            : b.name + " · " + b.capacity,
        pos.x,
        pos.y,
        theme?.standingLabelColor ?? "#203636",
        pos.size,
        pos.w * 0.76,
        "title",
      );
  } else if (b.kind === "text") {
    g.roundRect(x, y, b.w, b.h, 4)
      .fill({ color: b.color, alpha: 0.07 })
      .stroke({ color: b.color, width: 1, alpha: 0.45 });
    label(b.name, 0, 0, b.color, b.fontSize || 14, b.w - 6, "title");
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
    if (theme?.showTableLabels !== false)
      label(
        b.name,
        0,
        occupied ? y - 10 : 0,
        theme?.tableLabelColor ?? "#284944",
        12,
        b.w - 6,
        "title",
      );
  }
  if (!list.length && b.kind === "rows") {
    g.rect(-11, -11, 22, 22).stroke({ width: 1, color: "#95aca8" });
    label(labels?.emptyBlock ?? "-", 0, 0, "#51645c", 10);
  }
  const rows = new Set<string | number>();
  const companionText = labels?.companion ?? "C";
  for (const s of list) {
    if (clip) {
      const p = world(b, s);
      if (p.x < clip.x || p.x > clip.right || p.y < clip.y || p.y > clip.bottom)
        continue;
    }
    const marked = selection.has(s.id);
    const disabled = s.disabled ? disabledStyle : undefined;
    const seatColor = seatFill(s, colors, disabled?.color) ?? color;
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
      if (disabled?.strike) {
        const [x1, y1, x2, y2] = seatStrike(s.x, s.y, s.angle, seatSize);
        g.moveTo(x1, y1)
          .lineTo(x2, y2)
          .stroke({
            color: seatInk(seatColor),
            alpha: seatAlpha,
            width: 1.25,
          });
      }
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
      if (s.companion)
        label(companionText, s.x, s.y, "white", 10, 12, "companion", s);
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
          "seatNumber",
          s,
        );
    }
    if (s.note && !customSeat && disabled?.showNote !== false)
      g.circle(s.x + 5, s.y - 5, 2.4)
        .fill(noteFill)
        .stroke({ color: noteStroke, width: 0.7 });
    if (s.rowLabel)
      label(s.rowLabel, s.x, s.y - 10, "#173b3b", 7, 17, "rowLabel", s);
    if (
      b.kind === "rows" &&
      showRowLabels &&
      shouldShowRowLabels(b) &&
      !joined &&
      (!clip || s.columnIndex === 0) &&
      !s.skipRowLabel &&
      !rows.has(s.rowIndex ?? s.autoRow)
    ) {
      rows.add(s.rowIndex ?? s.autoRow);
      writeAutoRow(label, o, s, theme, selection.has(b.id));
    }
  }
  if (
    hasSection(o) &&
    !(
      (b.layout === "fan" || b.ellipse) &&
      selection.has(b.id) &&
      selection.size === 1
    )
  )
    writeSection(label, o);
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
