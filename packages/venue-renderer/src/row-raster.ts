import { labelWriter, writeAutoRow, writeSection, hasSection } from "./render";
import { resetText, type FormatRun } from "./text";
import { seatInk } from "./seat-ink";
import { seatFill, seatStrike } from "./seat-appearance";
import { Container, Sprite, Texture } from "pixi.js";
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

export type RowCacheSkipReason =
  | "disabled"
  | "geometry"
  | "scale"
  | "canvas"
  | "selection"
  | "labels"
  | "dimensions"
  | "budget"
  | "vector"
  | "custom";

/** Bounded, screen-resolution cache for local seat runs. Parent transforms stay on the container. */
export function rowRaster(bytes: number, compact: boolean) {
  let allocated = 0;
  const cache = new WeakMap<
    Container,
    { canvas: HTMLCanvasElement; sprite: Sprite }
  >();
  function paint(
    shape: DrawShape,
    bands: Palette,
    detail: boolean,
    selection: ReadonlySet<string>,
    scale: number,
    hideLabels: boolean,
    reuse?: Container,
    paletteMap?: ReadonlyMap<string, string>,
    theme?: ViewerTheme,
    labels?: ViewerLabels,
    maxScale = 4,
    drawSeatCanvas?: ViewerRenderHooks["drawSeatCanvas"],
    allowRowLabels = false,
    format?: FormatRun,
    joined = false,
    density = 4,
    showRowLabels = true,
  ): Container | RowCacheSkipReason {
    const { b, list } = shape;
    // Straight runs can share a texture with their fixed row legend. Keep complex
    // layout, custom paint and oversized geometry on the original vector path.
    const whole = !shape.chunk;
    const showRows = showRowLabels && shouldShowRowLabels(b);
    const styles = theme?.text;
    const customRow = !!(whole || format || styles?.autoRow);
    const customCompanion = !!(format || styles?.companion);
    const customNumber = !!(format || styles?.seatNumber);
    const bakeRows =
      !customRow &&
      compact &&
      allowRowLabels &&
      showRows &&
      b.kind === "rows" &&
      b.layout !== "fan" &&
      !b.ellipse &&
      !b.path &&
      !b.parts?.length &&
      (theme?.seat?.size ?? 14.8) <= 16;
    const offset = b.mirrored ? 24 : -24;
    if (!bytes) return "disabled";
    if ((whole && !drawSeatCanvas) || !list.length) return "geometry";
    if (scale > maxScale) return "scale";
    if (typeof CanvasRenderingContext2D.prototype.roundRect !== "function")
      return "canvas";
    if (selection.has(b.id)) return "selection";
    const section = hasSection(shape);
    if (section && !whole && !format && !styles?.section) return "labels";
    let hasLegend = false,
      padded = false,
      complex = false;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const s of list) {
      if (s.note) padded = true;
      if (s.angle || s.companion) complex = true;
      if (selection.size && selection.has(s.id)) return "selection";
      if (
        (s.rowLabel && !whole && !format && !styles?.rowLabel) ||
        (!customRow && !bakeRows && showRows && s.autoRow && !s.skipRowLabel)
      )
        return "labels";
      if (bakeRows && !s.skipRowLabel && s.autoRow) {
        hasLegend = true;
        if (!/^[A-Z0-9]+$/.test(s.autoRow)) padded = true;
        minX = Math.min(minX, s.x + offset);
        maxX = Math.max(maxX, s.x + offset);
      }
      if (s.companion && !customCompanion) hasLegend = true;
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }
    // A 14.8-unit default chair leaves >2 physical pixels of padding at
    // 4x. Keep extra clearance for notes, long runs and non-ASCII legends.
    const padY =
      compact &&
      scale === 4 &&
      allowRowLabels &&
      list.length >= 12 &&
      minY === maxY &&
      !drawSeatCanvas &&
      !theme?.seat?.size &&
      !theme?.fontFamily &&
      !complex
        ? padded || Math.ceil((maxX - minX + 22) * 4) * 72 > 128000
          ? 9
          : 8
        : 11;
    const left = minX - 11,
      top = minY - padY;
    // Only supersample visible legends at detail zoom. Patches reuse the
    // original density even if the remaining cache budget has changed.
    if (hasLegend && !hideLabels && scale === 3 && maxScale >= 4) {
      const w = Math.ceil((maxX + 11 - left) * 4),
        h = Math.ceil((maxY + 11 - top) * 4);
      if (
        reuse
          ? cache.get(reuse)?.canvas.width === w
          : w * h <= 128000 &&
            Math.max(w, h) <= 2048 &&
            (allocated + w * h) * 4 <= bytes
      )
        scale = 4;
    }
    const width = Math.ceil((maxX + 11 - left) * scale),
      height = Math.ceil((maxY + padY - top) * scale);
    if (width * height > 128000 || Math.max(width, height) > 2048)
      return "dimensions";
    const node = reuse ?? new Container();
    let state = cache.get(node);
    if (!state) {
      if (reuse) return "vector";
      if ((allocated + width * height) * 4 > bytes) return "budget";
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const sprite = node.addChild(new Sprite(Texture.from(canvas, true)));
      sprite.position.set(left, top);
      sprite.scale.set(1 / scale);
      state = { canvas, sprite };
      cache.set(node, state);
      allocated += width * height;
      const texture = sprite.texture;
      node.once("destroyed", () => {
        allocated -= width * height;
        texture.destroy(true);
        canvas.width = canvas.height = 0;
      });
    }
    if (reuse && (format || styles)) {
      resetText(node);
      // Retain the base sprite and its backing texture across content patches.
      if (node.children.length > 1)
        for (const child of node.removeChildren(1))
          child.destroy({ children: true });
    }
    const ctx = state.canvas.getContext("2d", {
      willReadFrequently: compact,
    })!;
    ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
    // A new canvas is transparent. Only patches need to erase previous ink.
    if (reuse) ctx.clearRect(left, top, width / scale, height / scale);
    const palette =
      paletteMap ?? new Map(bands.map((band) => [band.id, band.color]));
    const fontFamily = theme?.fontFamily ?? DEFAULT_FONT_FAMILY;
    const seatSize = theme?.seat?.size ?? 14.8;
    const seatRadius = theme?.seat?.radius ?? 3.6;
    const seatShape = theme?.seat?.shape ?? "rounded-rect";
    const fallbackColor =
      b.tint ?? palette.get(b.band) ?? theme?.fallbackColor ?? "#70817c";
    const disabledStyle = theme?.seat?.disabled;
    const noteFill = theme?.noteFill ?? "#ffeb99";
    const noteStroke = theme?.noteStroke ?? "#5b4f29";
    const companionText = labels?.companion ?? "C";
    if (detail || drawSeatCanvas) ctx.font = `500 8px ${fontFamily}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const customDrawn = drawSeatCanvas ? new Set<string>() : undefined;
    for (const s of list) {
      const disabled = s.disabled ? disabledStyle : undefined;
      const seatAlpha = s.opacity ?? 1;
      const fillColor =
        seatFill(s, palette, disabledStyle?.color) ?? fallbackColor;
      if (
        drawSeatCanvas?.({
          seat: s,
          color: fillColor,
          alpha: seatAlpha,
          showNumber: detail && !s.suppressNumber,
          ctx,
        })
      ) {
        customDrawn!.add(s.id);
        continue;
      }
      ctx.globalAlpha = seatAlpha;
      ctx.fillStyle = fillColor;
      ctx.beginPath();
      if (seatShape === "circle") {
        ctx.arc(s.x, s.y, seatSize / 2, 0, 2 * Math.PI);
      } else if (s.angle) {
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate((s.angle * Math.PI) / 180);
        ctx.moveTo(-4.4, -7.4);
        ctx.lineTo(4.4, -7.4);
        ctx.lineTo(7.4, -4.4);
        ctx.lineTo(7.4, 4.4);
        ctx.lineTo(4.4, 7.4);
        ctx.lineTo(-4.4, 7.4);
        ctx.lineTo(-7.4, 4.4);
        ctx.lineTo(-7.4, -4.4);
        ctx.closePath();
        ctx.restore();
      } else
        ctx.roundRect(
          s.x - seatSize / 2,
          s.y - seatSize / 2,
          seatSize,
          seatSize,
          seatRadius,
        );
      ctx.fill();
      if (disabled?.strike) {
        const [x1, y1, x2, y2] = seatStrike(s.x, s.y, s.angle, seatSize);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = seatInk(fillColor);
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (s.accessible && !s.companion) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3.6, 0, 2 * Math.PI);
        ctx.strokeStyle = "white";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (s.note && disabled?.showNote !== false) {
        ctx.beginPath();
        ctx.arc(s.x + 5, s.y - 5, 2.4, 0, 2 * Math.PI);
        ctx.fillStyle = noteFill;
        ctx.fill();
        ctx.strokeStyle = noteStroke;
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }
    if (!hideLabels) {
      const flip =
        shouldFlipLabels(b) && Math.cos((b.rotation * Math.PI) / 180) < 0;
      // Styled glyphs are separate from the cached chair canvas. Preserve
      // the fast path for unmodified roles and for ordinary digit runs.
      const write =
        whole || format || styles
          ? labelWriter(
              node,
              b,
              fontFamily,
              false,
              false,
              theme,
              format,
              density,
            )
          : undefined;
      if (write) {
        if (section) writeSection(write, shape);
        const seen = whole ? new Set<number | string>() : undefined;
        if (customRow || styles?.rowLabel)
          for (const s of list) {
            if (s.rowLabel)
              write(s.rowLabel, s.x, s.y - 10, "#173b3b", 7, 17, "rowLabel", s);
            if (
              customRow &&
              showRows &&
              !joined &&
              b.kind === "rows" &&
              !s.skipRowLabel &&
              s.autoRow &&
              !seen?.has(s.rowIndex ?? s.autoRow)
            ) {
              seen?.add(s.rowIndex ?? s.autoRow);
              writeAutoRow(write, shape, s, theme);
            }
          }
      }
      if (bakeRows && hasLegend) {
        ctx.save();
        ctx.font = `500 10px ${fontFamily}`;
        ctx.fillStyle = theme?.rowLabelColor ?? "#536c70";
        for (const s of list) {
          if (s.skipRowLabel || !s.autoRow) continue;
          ctx.save();
          ctx.translate(s.x + offset, s.y);
          if (flip) ctx.rotate(Math.PI);
          const width = ctx.measureText(s.autoRow).width;
          if (width > 17) ctx.scale(17 / width, 17 / width);
          ctx.fillText(s.autoRow, 0, 0);
          ctx.restore();
        }
        ctx.restore();
      }
      // Settled digits live in a separate layer. Only companions need base text.
      if (detail || complex)
        for (const s of list) {
          if (
            customDrawn?.has(s.id) ||
            (!s.companion && (!detail || s.suppressNumber || s.accessible))
          )
            continue;
          const ink = s.companion
            ? "white"
            : seatInk(
                seatFill(s, palette, disabledStyle?.color) ?? fallbackColor,
                theme?.seat?.labelColor,
              );
          const value = s.companion ? companionText : String(s.num);
          if (s.companion ? customCompanion : customNumber) {
            write!(
              value,
              s.x,
              s.y,
              ink,
              s.companion ? 10 : 8,
              s.companion ? 12 : 13,
              s.companion ? "companion" : "seatNumber",
              s,
            );
            continue;
          }
          ctx.fillStyle = ink;
          if (!flip && !s.companion && value.length <= 2) {
            ctx.fillText(value, s.x, s.y, 13);
            continue;
          }
          ctx.save();
          ctx.translate(s.x, s.y);
          if (flip) ctx.rotate(Math.PI);
          if (s.companion) ctx.font = `500 10px ${fontFamily}`;
          const ratio = Math.min(
            1,
            (s.companion ? 12 : 13) / ctx.measureText(value).width,
          );
          ctx.scale(ratio, ratio);
          ctx.fillText(value, 0, 0);
          ctx.restore();
        }
    }
    if (reuse) state.sprite.texture.source.update();
    return node;
  }
  return Object.assign(paint, {
    pixels: () => allocated,
    pixelsOf(node: Container) {
      const canvas = cache.get(node)?.canvas;
      return canvas ? canvas.width * canvas.height : 0;
    },
    owns: (node: Container) => cache.has(node),
  });
}
