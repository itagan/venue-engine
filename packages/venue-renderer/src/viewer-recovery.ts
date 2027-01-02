import { local, type PointXY } from "@itagan/venue-geometry";
import { Container } from "pixi.js";
import { createDetailBudget } from "./detail-budget";
import { labelWriter } from "./render";
import { seatFill } from "./seat-appearance";
import { seatInk } from "./seat-ink";
import { DEFAULT_FONT_FAMILY, type ViewerTheme } from "./theme";
import type { DrawShape } from "./shape";
import type { FormatRun } from "./text";

function distanceToChunk(shape: DrawShape, center: PointXY) {
  const box = shape.chunk?.bounds;
  if (!box) return 0; // No lower bound for unsplit geometry.
  const x = Math.max(box.minX - center.x, 0, center.x - box.maxX);
  const y = Math.max(box.minY - center.y, 0, center.y - box.maxY);
  return x * x + y * y;
}

/** Chunk bounds can overlap on rotated, curved and staggered rows. Verify the
 * first candidate against the actual seat positions in competing chunks. */
function orderByCenter<T extends DrawShape>(blocks: T[], center: PointXY) {
  const ranked = blocks.map((block) => ({
    block,
    distance: block.list.length ? distanceToChunk(block, center) : Infinity,
  }));
  ranked.sort((a, b) =>
    a.distance === b.distance ? 0 : a.distance - b.distance,
  );
  let nearest = Infinity;
  let first = 0;
  for (let i = 0; i < ranked.length && ranked[i].distance < nearest; i++) {
    const { block } = ranked[i];
    const point = local(block.b, center);
    for (const seat of block.list) {
      const dx = seat.x - point.x;
      const dy = seat.y - point.y;
      const distance = dx * dx + dy * dy;
      if (distance < nearest) {
        first = i;
        nearest = distance;
      }
    }
  }
  if (first > 0) ranked.unshift(...ranked.splice(first, 1));
  return ranked.map(({ block }) => block);
}

// Ordinary seat numbers can disappear during motion without invalidating the seat surface.
function paintSeatNumbers(
  o: DrawShape,
  selection: ReadonlySet<string>,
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

// The two editor entry points never schedule progressive Viewer work.
export function createViewerRecovery() {
  const budget = createDetailBudget();
  let centered:
    { source: DrawShape[]; center: PointXY; visible: DrawShape[] } | undefined;

  function prepare<T extends DrawShape>(
    blocks: T[],
    view: { readonly center: PointXY },
    prioritize: boolean,
    incremental: boolean,
    cold: boolean,
    inView: (shape: T) => boolean,
  ) {
    let queue = blocks;
    if (prioritize) {
      const center = view.center;
      if (
        centered?.source !== blocks ||
        centered.center.x !== center.x ||
        centered.center.y !== center.y
      )
        centered = {
          source: blocks,
          center,
          visible: orderByCenter(blocks, center),
        };
      queue = centered.visible as T[];
    } else centered = undefined;
    let first: DrawShape | undefined;
    if (incremental && cold) {
      if (prioritize) first = queue.find(inView);
      else {
        const center = view.center;
        let nearest = Infinity;
        for (const block of blocks) {
          if (!inView(block)) continue;
          const d = block.chunk
            ? distanceToChunk(block, center)
            : (block.b.x - center.x) ** 2 + (block.b.y - center.y) ** 2;
          if (d < nearest) {
            nearest = d;
            first = block;
            if (!d) break;
          }
        }
      }
    }

    return { queue, first };
  }
  function reset() {
    budget.reset();
    centered = undefined;
  }
  return { prepare, reset, paintSeatNumbers, budget };
}
