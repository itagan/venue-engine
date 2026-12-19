import type { Application, Container } from "pixi.js";
import type { CameraContainer } from "./camera";
import { world, fitViewport } from "@ep/venue-geometry";
import type { DrawShape, Palette } from "./shape";
import { paintShape } from "./render";

export function createLayer(layer: Container) {
  const cache = new Map<
    string,
    { shape: DrawShape; key: string; node: Container }
  >();

  function draw<T extends DrawShape>(
    app: Application,
    view: CameraContainer,
    blocks: T[],
    bands: Palette,
    selection: Set<string>,
    detail: boolean,
    sameRing?: (a: T["b"], b: T["b"]) => boolean,
    hideLabels = false,
  ) {
    const paletteKey = bands.map((b) => b.id + ":" + b.color).join(",");

    const live = new Set(blocks.map((o) => o.b.id));
    for (const [id, entry] of cache)
      if (!live.has(id)) {
        entry.node.destroy({ children: true });
        cache.delete(id);
      }
    // Quantized overscan keeps cached labels stable during small pans.
    const unitSize = 192 / view.scale.x;
    const edge = (px: number) => Math.floor(px / 192) * unitSize;
    const visible = {
      x: edge(-view.x) - unitSize,
      y: edge(-view.y) - unitSize,
      right: edge(app.screen.width - view.x) + 2 * unitSize,
      bottom: edge(app.screen.height - view.y) + 2 * unitSize,
    };
    const showSet = new Set<string>();
    blocks.forEach((o, index) => {
      const b = o.b;
      const extent = Math.hypot(o.w, o.h) / 2 + Math.abs(o.cy) + 40;
      if (
        b.x + extent < visible.x ||
        b.y + extent < visible.y ||
        b.x - extent > visible.right ||
        b.y - extent > visible.bottom
      ) {
        const hidden = cache.get(b.id);
        if (hidden) hidden.node.visible = false;
        return;
      }
      showSet.add(b.id);
      const clip =
        o.list.length >= 1000 &&
        (detail ||
          extent * view.scale.x > Math.max(app.screen.width, app.screen.height))
          ? visible
          : undefined;
      const marked = selection.has(b.id)
        ? "block"
        : selection.size
          ? o.list
              .filter((s) => selection.has(s.id))
              .map((s) => s.key)
              .join(",")
          : "";
      const joined =
        o.joined ??
        (b.layout === "扇形" &&
          blocks.some(({ b: other }) => other !== b && sameRing?.(b, other)));
      const flipped =
        (b.stadiumId || b.layout === "扇形") &&
        Math.cos((b.rotation * Math.PI) / 180) < 0;
      const fanSelected =
        b.layout === "扇形" && selection.size === 1 && marked === "block";
      const clipKey = clip
        ? `${clip.x},${clip.y},${clip.right},${clip.bottom},${b.x},${b.y},${b.rotation}`
        : "";
      const key = `${joined ? 1 : 0}|${detail ? 1 : 0}|${hideLabels ? 1 : 0}|${flipped ? 1 : 0}|${fanSelected ? 1 : 0}|${marked}|${clipKey}|${paletteKey}|${b.name ?? ""}|${b.color ?? ""}|${b.capacity ?? ""}|${b.band ?? ""}|${b.section ?? ""}|${b.mirrored ? 1 : 0}|${b.fontSize ?? ""}|${b.objectType ?? ""}|${b.tableShape ?? ""}`;
      let entry = cache.get(b.id);
      if (
        !entry ||
        entry.shape !== o ||
        entry.key !== key ||
        entry.shape.b.parts !== o.b.parts ||
        entry.shape.b.polygon !== o.b.polygon
      ) {
        entry?.node.destroy({ children: true });
        const node = paintShape(
          o,
          bands,
          selection,
          detail,
          joined,
          clip,
          hideLabels,
        );
        layer.addChildAt(node, Math.min(index, layer.children.length));
        entry = { node, shape: o, key };
        cache.set(b.id, entry);
      }
      entry.node.visible = true;
      entry.node.position.set(b.x, b.y);
      entry.node.angle = b.rotation;
    });
    // Hide any cached blocks not passed in (when caller pre-filters via spatial index)
    if (showSet.size < cache.size) {
      for (const [id, entry] of cache) {
        if (!showSet.has(id)) entry.node.visible = false;
      }
    }
  }
  return { draw, clear: () => cache.clear() };
}
export function fitScene(
  app: Application,
  view: CameraContainer,
  blocks: DrawShape[],
) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (const { b, w, h, cy } of blocks) {
    for (const x of [-w / 2, w / 2])
      for (const y of [cy - h / 2, cy + h / 2]) {
        const p = world(b, { x, y });
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
  }
  const { width, height } = app.screen;
  const bounds = fitViewport(
    Math.max(400, maxX - minX),
    Math.max(300, maxY - minY),
  );
  let base = Math.min(
    1.5,
    (width - 32) / bounds.width,
    (height - 74) / bounds.depth,
  );
  base = Math.max(0.001, base);
  view.setZoom(base, false);
  view.moveCenter(
    isFinite(minX) ? (minX + maxX) / 2 : 0,
    isFinite(minY) ? (minY + maxY) / 2 : 0,
  );
  return base;
}
