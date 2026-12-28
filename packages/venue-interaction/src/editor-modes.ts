import { polygonBounds, type PointXY } from "@itagan/venue-geometry";
import type { Block, Kind } from "@itagan/venue-placement";
import { computeCurveBend } from "./editor-shapes";
import type { KeyboardInput } from "./editor-types";

type Value<T> = { value: T };

export interface DrawingModeDeps {
  corners: Value<PointXY[]>;
  tool: Value<Kind | "select" | "seat" | "brush" | "pan" | "measure">;
  tooltip: Value<string>;
  redraw: () => void;
  notify: (message: string) => void;
  make: (kind: Kind, p: PointXY) => Block;
  add: (b: Block) => void;
}

/**
 * Manage multi-point polygon drawing (standing / boundary) and free-row curve
 * bending modes for `createInteraction`.
 */
export function createDrawingModes(deps: DrawingModeDeps) {
  let cursor: PointXY | undefined;
  let bending: { b: Block; mid: PointXY } | undefined;

  function clearPolygon() {
    deps.corners.value = [];
    cursor = undefined;
    deps.redraw();
  }

  function finishPolygon() {
    const shape = polygonBounds(deps.corners.value);
    if (!shape) {
      deps.notify("至少需要三个角点，边线不能交叉或重叠");
      return;
    }
    const b = deps.make(
      deps.tool.value === "boundary" ? "boundary" : "standing",
      shape,
    );
    Object.assign(b, shape);
    clearPolygon();
    deps.add(b);
  }

  function finishCurve() {
    if (!bending) return;
    const b = bending.b;
    clearCurve();
    deps.add(b);
  }

  function clearCurve() {
    if (!bending) return;
    bending = undefined;
    deps.tooltip.value = "";
    deps.redraw();
  }

  function bend(p: PointXY) {
    if (!bending) return;
    const { b, mid } = bending;
    const next = computeCurveBend(b, mid, p);
    Object.assign(b, {
      curve: next.depth,
      layout: next.layout,
      x: next.x,
      y: next.y,
    });
    deps.tooltip.value = next.tooltip;
    deps.redraw();
  }

  function polygonKey(e: KeyboardInput) {
    if (bending && ["Enter", "Escape"].includes(e.key)) {
      if (e.key === "Enter") finishCurve();
      else clearCurve();
      e.preventDefault();
      return true;
    }
    if (!deps.corners.value.length) return false;
    if (e.key === "Enter") finishPolygon();
    else if (
      e.key === "Backspace" ||
      e.key === "Delete" ||
      ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")
    ) {
      deps.corners.value.pop();
      deps.redraw();
    } else if (e.key === "Escape") clearPolygon();
    else return false;
    e.preventDefault();
    return true;
  }

  return {
    get cursor() {
      return cursor;
    },
    setCursor(p: PointXY | undefined) {
      cursor = p;
    },
    get bending() {
      return bending;
    },
    startCurve(b: Block) {
      bending = { b, mid: { x: b.x, y: b.y } };
      deps.tooltip.value = "移动鼠标调整弧度 · 单击确认 · Esc 取消";
    },
    clearPolygon,
    finishPolygon,
    finishCurve,
    clearCurve,
    bend,
    polygonKey,
  };
}
