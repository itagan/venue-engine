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
  boundaryStyle,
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
function drawCheck(
  g: Graphics,
  x: number,
  y: number,
  deg: number,
  color: string,
  round: boolean,
) {
  const p = round ? [-3.5, 0.2, -1, 2.7, 3.7, -2.5] : [-4, 0, -1, 3, 4, -3];
  const r = round && deg ? (deg * Math.PI) / 180 : 0;
  const c = Math.cos(r),
    t = Math.sin(r);
  g.moveTo(x + p[0] * c - p[1] * t, y + p[0] * t + p[1] * c)
    .lineTo(x + p[2] * c - p[3] * t, y + p[2] * t + p[3] * c)
    .lineTo(x + p[4] * c - p[5] * t, y + p[4] * t + p[5] * c)
    .stroke({
      color,
      width: 2,
      ...(round && { cap: "round", join: "round" }),
    });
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
function sampling(min: number, max: number, density: number) {
  return min === 2 && density <= 3 ? 2 : Math.max(min, Math.min(max, density));
}
export function refineLabels(group: Container, density: number) {
  for (const child of group.children) {
    const cap = scalable.get(child);
    if (!cap) continue;
    const t = child as Text;
    const next = sampling(cap.min, cap.max, density);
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
      // 限制共享图集字符集，避免跨过缩放阈值时逐席生成文字纹理。
      const atlas =
        ((role === "seatNumber" || role === "autoRow" || role === "rowLabel") &&
          /^[0-9]+$/.test(value)) ||
        (role === "seatNumber" && /^[A-Za-z0-9-]{1,12}$/.test(value));
      const Label = atlas ? BitmapText : Text;
      const t = new Label({
        text: value,
        style: {
          fontFamily,
          fontSize: size,
          fill: color,
          fontWeight: String(weight) as "400" | "500" | "600" | "700",
        },
        ...(atlas ? {} : { resolution: 2 }),
      });
      if (angle) t.angle = angle;
      t.anchor.set(0.5);
      t.position.set(x, y);
      const width = t.width;
      // Check unscaled height so fitting cannot admit very large custom fonts.
      const height = atlas ? 0 : t.height;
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
      // BitmapText already shares Pixi's 100px glyph atlas. Bound
      // supersampling for free-form labels before fitting them to the seat.
      const wide = role === "section" || role === "title";
      if (
        !atlas &&
        role &&
        width <= (wide ? 160 : 64) &&
        height <= (wide ? 28 : 20)
      ) {
        if (role === "seatNumber") t.resolution = 4;
        else {
          const min = role === "title" && !sharpTitles ? 2 : wide ? 3 : 4,
            max = width > 80 ? 6 : 12;
          scalable.set(t, { min, max });
          t.resolution = sampling(min, max, density);
        }
      }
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

export function paintShape(
  o: DrawShape,
  bands: Palette,
  selection: ReadonlySet<string>,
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
  colors = new Map(bands.map((v) => [v.id, v.color])),
) {
  const { b, w, h, cy, list } = o;
  const seatSize = theme?.seat?.size ?? 14.8;
  const seatRadius = theme?.seat?.radius ?? 3.6;
  const seatShape = theme?.seat?.shape ?? "rounded-rect";
  const fontFamily = theme?.fontFamily ?? DEFAULT_FONT_FAMILY;
  const fallbackColor = theme?.fallbackColor ?? "#70817c";
  const sel = theme?.seat?.selection;
  const selMode = sel?.mode ?? "outline";
  const selStroke = sel?.stroke ?? theme?.selectionStroke ?? "#132c37";
  const selFill = sel?.fill ?? selStroke;
  const selIcon = sel?.iconColor ?? theme?.selectionIconColor ?? "#ffffff";
  const selWidth = Number.isFinite(sel?.strokeWidth)
    ? Math.max(0.5, Math.min(6, sel!.strokeWidth!))
    : 2;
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

  const color = b.tint ?? colors.get(b.band) ?? fallbackColor;
  const x = -b.w / 2,
    y = -b.h / 2;
  const drawCutouts = (
    pts: PointXY[] | undefined,
    holes: PointXY[][] | undefined,
    strokeStyle: { color: string; width: number; alpha: number },
  ) => {
    if (pts && holes) for (const h of holes) g.poly(h).cut();
    if (!strokeStyle.width) return;
    if (pts) g.poly(pts).stroke(strokeStyle);
    else g.stroke(strokeStyle);
    if (pts && holes) for (const h of holes) g.poly(h).stroke(strokeStyle);
  };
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
    const style = boundaryStyle(theme, b, color);
    g.fill({ color: style?.color ?? color, alpha: style?.alpha ?? 0.07 });
    drawCutouts(pts, holes, {
      color: style?.strokeColor ?? color,
      width: style?.width ?? 2,
      alpha: style?.strokeAlpha ?? 1,
    });
    label(b.name, 0, y - 10, style?.color ?? color, 12, b.w);
  } else if (b.kind === "standing") {
    const isSelected = selection.has(b.id);
    const pts = polygonPoints(b);
    const holes = polygonHolePoints(b);
    if (pts) g.poly(pts);
    else g.roundRect(x, y, b.w, b.h, 6);
    g.fill({ color, alpha: (isSelected ? 0.28 : 0.17) * (b.opacity ?? 1) });
    drawCutouts(pts, holes, {
      color: isSelected ? selStroke : color,
      alpha: b.opacity ?? 1,
      width: isSelected ? 3 : 2,
    });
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
    const nativeFill =
      marked && selMode === "fill" && !hooks?.drawSeat && !hooks?.drawSelection;
    const customSeat = nativeFill || (ctx && hooks?.drawSeat?.(ctx));
    if (nativeFill) {
      seatPath(g, s.x, s.y, s.angle, seatSize, seatRadius, seatShape).fill({
        color: selFill,
        alpha: Math.max(seatAlpha, 0.98),
      });
    } else if (!customSeat) {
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
      const customSel = !nativeFill && ctx && hooks?.drawSelection?.(ctx);
      if (!customSel) {
        const inset = selMode === "inset";
        if (!nativeFill) {
          const w = inset ? Math.min(selWidth, seatSize / 3) : selWidth;
          seatPath(
            g,
            s.x,
            s.y,
            s.angle,
            inset ? seatSize - w : seatSize + 1.2,
            inset ? Math.max(0, seatRadius - w / 2) : seatRadius,
            seatShape,
          ).stroke({ color: selStroke, width: w });
        }
        drawCheck(g, s.x, s.y, s.angle, selIcon, nativeFill || inset);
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
