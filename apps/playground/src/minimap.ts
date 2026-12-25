import {
  createMinimapProjection,
  documentBounds,
} from "@itagan/venue-engine/geometry";
import type { VenueDocument } from "@itagan/venue-engine";

export interface MinimapController {
  updateViewport(center: { x: number; z: number }): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

/**
 * Render an interactive SVG minimap inside `.surface` using
 * `documentBounds` + `createMinimapProjection` for bidirectional pan sync.
 */
export function createPlaygroundMinimap(
  container: HTMLElement,
  doc: VenueDocument,
  onJump: (worldX: number, worldZ: number) => void,
): MinimapController {
  const width = 148;
  const height = 96;
  const box = documentBounds(
    doc.entities.map((e) => ({
      x: e.position.x,
      z: e.position.z,
      width: e.width,
      depth: e.depth,
      rotation: e.rotation,
    })),
  );
  const proj = createMinimapProjection(box, width, height);

  const svgNs = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNs, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.classList.add("pg-minimap");
  svg.setAttribute("aria-label", "场馆鸟瞰小地图");

  const palette = new Map(
    (doc.presentation?.palette ?? []).map((b) => [b.id, b.color]),
  );

  for (const e of doc.entities) {
    const tl = proj.toMap(e.position.x - e.width / 2, e.position.z - e.depth / 2);
    const br = proj.toMap(e.position.x + e.width / 2, e.position.z + e.depth / 2);
    const rect = document.createElementNS(svgNs, "rect");
    rect.setAttribute("x", String(Math.min(tl.x, br.x)));
    rect.setAttribute("y", String(Math.min(tl.y, br.y)));
    rect.setAttribute("width", String(Math.max(3, Math.abs(br.x - tl.x))));
    rect.setAttribute("height", String(Math.max(3, Math.abs(br.y - tl.y))));
    rect.setAttribute("rx", "1.5");
    rect.setAttribute(
      "fill",
      e.kind === "stage"
        ? "#21404d"
        : (e.styleId ? palette.get(e.styleId) : undefined) ?? "#64748b",
    );
    rect.setAttribute("fill-opacity", "0.65");
    svg.appendChild(rect);
  }

  const dot = document.createElementNS(svgNs, "circle");
  dot.setAttribute("r", "4");
  dot.setAttribute("fill", "#087764");
  dot.setAttribute("stroke", "#ffffff");
  dot.setAttribute("stroke-width", "1.5");
  svg.appendChild(dot);

  const jumpFromPointer = (ev: PointerEvent) => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((ev.clientX - rect.left) / rect.width) * width;
    const y = ((ev.clientY - rect.top) / rect.height) * height;
    const world = proj.toWorld(x, y);
    onJump(world.x, world.z);
  };

  let dragging = false;
  svg.addEventListener("pointerdown", (ev) => {
    dragging = true;
    jumpFromPointer(ev);
  });
  svg.addEventListener("pointermove", (ev) => {
    if (dragging) jumpFromPointer(ev);
  });
  window.addEventListener("pointerup", () => {
    dragging = false;
  });

  container.appendChild(svg);

  return {
    updateViewport(center) {
      const p = proj.toMap(center.x, center.z);
      dot.setAttribute("cx", String(Math.max(4, Math.min(width - 4, p.x))));
      dot.setAttribute("cy", String(Math.max(4, Math.min(height - 4, p.y))));
    },
    setVisible(visible) {
      svg.style.display = visible ? "" : "none";
    },
    destroy() {
      svg.remove();
    },
  };
}
