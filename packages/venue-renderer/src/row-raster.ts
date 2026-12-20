import { Container, Sprite, Texture } from "pixi.js";
import type { DrawShape, Palette } from "./shape";

/** Bounded, screen-resolution cache for local seat runs. Parent transforms stay on the container. */
export function rowRaster(megapixels: number) {
  let allocated = 0;
  const cache = new WeakMap<
    Container,
    { canvas: HTMLCanvasElement; sprite: Sprite }
  >();
  function paint(
    shape: DrawShape,
    bands: Palette,
    detail: boolean,
    selection: Set<string>,
    scale: number,
    hideLabels: boolean,
    reuse?: Container,
    paletteMap?: ReadonlyMap<string, string>,
  ) {
    const { b, list } = shape;
    if (
      !shape.chunk ||
      !list.length ||
      selection.has(b.id) ||
      (shape.chunk.last &&
        (b.section || ((b.rows ?? 0) > 1 && (b.start !== 1 || !b.letters)))) ||
      scale > 4 ||
      typeof CanvasRenderingContext2D.prototype.roundRect !== "function" ||
      list.some(
        (s) =>
          s.rowLabel ||
          (!b.stadiumId && s.autoRow && !s.skipRowLabel) ||
          selection.has(s.id),
      )
    )
      return;
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity;
    for (const s of list) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
    }
    const left = minX - 11,
      top = minY - 11;
    const width = Math.ceil((maxX + 11 - left) * scale),
      height = Math.ceil((maxY + 11 - top) * scale);
    if (width * height > 128000 || Math.max(width, height) > 2048) return;
    const node = reuse ?? new Container();
    let state = cache.get(node);
    if (!state) {
      if (reuse || allocated + width * height > megapixels * 1024 * 1024)
        return;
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
    const ctx = state.canvas.getContext("2d", {
      willReadFrequently: megapixels <= 4,
    })!;
    ctx.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
    ctx.clearRect(left, top, width / scale, height / scale);
    const palette = paletteMap ?? new Map(bands.map((band) => [band.id, band.color]));
    ctx.font = "500 8px PingFang SC,sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const s of list) {
      ctx.globalAlpha = s.opacity ?? 1;
      ctx.fillStyle =
        s.tint ??
        palette.get(s.band) ??
        b.tint ??
        palette.get(b.band) ??
        "#70817c";
      ctx.beginPath();
      if (s.angle) {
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
      } else ctx.roundRect(s.x - 7.4, s.y - 7.4, 14.8, 14.8, 3.6);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (s.accessible && !s.companion) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, 3.6, 0, 2 * Math.PI);
        ctx.strokeStyle = "white";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (s.note) {
        ctx.beginPath();
        ctx.arc(s.x + 5, s.y - 5, 2.4, 0, 2 * Math.PI);
        ctx.fillStyle = "#ffeb99";
        ctx.fill();
        ctx.strokeStyle = "#5b4f29";
        ctx.lineWidth = 0.7;
        ctx.stroke();
      }
    }
    if (!hideLabels) {
      const flip =
        (b.stadiumId || b.layout === "fan") &&
        Math.cos((b.rotation * Math.PI) / 180) < 0;
      ctx.fillStyle = "white";
      for (const s of list) {
        if (!s.companion && (!detail || s.accessible)) continue;
        const value = s.companion ? "伴" : String(s.num);
        if (!flip && !s.companion && value.length <= 2) {
          ctx.fillText(value, s.x, s.y, 13);
          continue;
        }
        ctx.save();
        ctx.translate(s.x, s.y);
        if (flip) ctx.rotate(Math.PI);
        if (s.companion) ctx.font = "500 10px PingFang SC,sans-serif";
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
  return Object.assign(paint, { pixels: () => allocated });
}
