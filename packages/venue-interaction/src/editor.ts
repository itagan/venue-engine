import {
  type FanGrip,
  type Shape,
  type Seat,
  type Kind,
  type Block,
  obstacles,
  clearPosition,
  joinTargets,
} from "@itagan/venue-placement";
import {
  createSeatLookup,
  pointDistance,
  polygonBounds,
  world,
  local,
  type Point,
  transform,
} from "@itagan/venue-geometry";
import { computeCurveBend } from "./editor-shapes";
import { constrainDrag } from "./editor-input";
import {
  capturePose,
  applyBend,
  applyVertex,
  applyResize,
  applyMove,
  applyRotate,
  applyDraftShape,
} from "./editor-drag";
import { hitTest, hoverFeedback } from "./editor-hit";
import { bounds, box, type Guide } from "./guides";

type Value<T> = { value: T };

export interface InteractionTransaction {
  readonly active: boolean;
  preview(fn: () => void): void;
  commit(): unknown;
  cancel(): void;
}

// Only the operations needed by editing tools, independent of the editor/store implementation.
export interface InteractionHost {
  state: { ref<T>(value: T): Value<T> };
  tool: Value<Kind | "select" | "seat" | "brush" | "pan" | "measure">;
  plan: Value<{ metersPerUnit: number; bands: { id: string; name: string }[] }>;
  shapes: Value<Shape[]>;
  chosen: Value<Set<string>>;
  ids: Value<string[]>;
  area: Value<{ blocks: Block[] }>;
  selected: Value<Block[]>;
  picks: Value<{ b: Block; s: Seat }[]>;
  ringSelection: Value<unknown>;
  band: Value<string>;
  brush: Value<string>;
  snap: Value<boolean>;
  avoid: Value<boolean>;
  preview: Value<boolean>;
  freeRow: Value<boolean>;
  curveRow: Value<boolean>;
  seatMove: Value<boolean>;
  toggleSeats: boolean;
  notify(message: string): void;
  make(kind: Kind, p: Point): Block;
  add(b: Block): void;
  beginTransaction(label?: string): InteractionTransaction;
  select(ids: string[]): void;
  paint(ids: Set<string>): void;
}

// The host maps screen coordinates to the venue and implements camera/pointer capture.
export interface PointerInput {
  clientX: number;
  clientY: number;
  button: number;
  pointerId: number;
  shiftKey: boolean;
  altKey: boolean;
}

export interface KeyboardInput {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  preventDefault(): void;
}

export interface InteractionPort {
  worldAt: (event: PointerInput) => Point;
  screenAt: (x: number, y: number) => Point;
  scale: () => number;
  origin: () => Point;
  pan: (x: number, y: number) => void;
  capture: (id: number) => void;
  release: () => void;
  hint: (title: string, cursor: string) => void;
  redraw: () => void;
}

export type HitResult = {
  o: Shape;
  seat?: Seat;
  grip?: FanGrip;
  bend?: boolean;
  vertex?: number;
  rotate?: boolean;
  corner?: Point;
};

export type GesturePose = {
  b: Block;
  x: number;
  y: number;
  rotation: number;
  w: number;
  h: number;
  rows: number;
  cols: number;
  polygon?: Point[];
  curve: number;
  gap: number;
  fanAngle?: number;
  layout?: Block["layout"];
};

export type GestureBase = {
  from: Point;
  to: Point;
  tx?: InteractionTransaction;
  screen: Point;
  poses: GesturePose[];
  base: string[];
  id: number;
};

export type MeasureGesture = GestureBase & {
  mode: "measure";
  secondPoint?: boolean;
};

export type CreateGesture = GestureBase & { mode: "create"; draft: Block };
export type BendGesture = GestureBase & { mode: "bend"; grip?: FanGrip };
export type VertexGesture = GestureBase & { mode: "vertex"; vertex: number };
export type ResizeGesture = GestureBase & { mode: "resize"; corner: Point };

export type MoveGesture = GestureBase & {
  mode: "move";
  last?: PointerInput;
  join?: ReturnType<typeof joinTargets>;
  moving?: ReturnType<typeof bounds>;
  targets?: ReturnType<typeof bounds>[];
  blocked?: ReturnType<typeof obstacles>;
};

export type SeatMoveGesture = GestureBase & {
  mode: "seatMove";
  translateSeats: (dx: number, dy: number, restore?: boolean) => void;
};

export type Gesture =
  | (GestureBase & { mode: "pan" | "box" | "rotate" | "brush" })
  | MeasureGesture
  | CreateGesture
  | BendGesture
  | VertexGesture
  | ResizeGesture
  | MoveGesture
  | SeatMoveGesture;
export function createInteraction(ed: InteractionHost, port: InteractionPort) {
  const { ref } = ed.state;
  const { tool, preview, shapes, plan, chosen, ids } = ed;
  const { redraw, worldAt: position } = port;
  const space = ref(false),
    tooltip = ref("");
  // Screen movement changes the projection, never the sampled world points.
  const measurement = ref<{
    from: Point;
    to: Point;
    meters: number;
    done: boolean;
  } | null>(null);
  function measure(from: Point, to: Point, done: boolean, axisLock: boolean) {
    if (axisLock)
      to =
        Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)
          ? { x: to.x, y: from.y }
          : { x: from.x, y: to.y };
    const m = plan.value.metersPerUnit;
    const meters = pointDistance(
      { x: from.x * m, z: from.y * m },
      { x: to.x * m, z: to.y * m },
    );
    measurement.value = { from, to, meters, done };
    redraw();
  }
  function clearMeasure() {
    if (measurement.value) {
      measurement.value = null;
      redraw();
    }
  }
  const guides = ref<Guide[]>([]);
  const distances = ref<{ x: number; y: number; value: string }[]>([]);
  const touched = new Map<string, Point & { angle: number }>();
  const brushing = ref(0);
  function sweep(from: Point, to: Point) {
    for (const { b, list, w, h, cy } of shapes.value) {
      if (!list.length) continue;
      const a = local(b, from),
        z = local(b, to);
      if (
        Math.min(a.x, z.x) > w / 2 ||
        Math.max(a.x, z.x) < -w / 2 ||
        Math.min(a.y, z.y) > cy + h / 2 ||
        Math.max(a.y, z.y) < cy - h / 2
      )
        continue;
      const rows = new Set<string>(),
        dx = z.x - a.x,
        dy = z.y - a.y;
      for (const s of list) {
        const ratio = Math.max(
          0,
          Math.min(
            1,
            ((s.x - a.x) * dx + (s.y - a.y) * dy) / (dx * dx + dy * dy || 1),
          ),
        );
        if (Math.hypot(s.x - a.x - ratio * dx, s.y - a.y - ratio * dy) > 9)
          continue;
        if (ed.brush.value === "seat")
          touched.set(s.id, { ...world(b, s), angle: b.rotation + s.angle });
        else rows.add(s.key.split("-")[0]);
      }
      if (rows.size)
        for (const s of list)
          if (ed.brush.value === "block" || rows.has(s.key.split("-")[0]))
            touched.set(s.id, { ...world(b, s), angle: b.rotation + s.angle });
    }
    brushing.value = touched.size;
    redraw();
  }
  let hovered = "";
  function clearHover() {
    if (!hovered) return;
    hovered = "";
    touched.clear();
    brushing.value = 0;
    redraw();
  }
  function resetStroke() {
    hovered = "";
    guides.value = [];
    distances.value = [];
    touched.clear();
    brushing.value = 0;
  }
  const corners = ref<Point[]>([]);
  let cursor: Point | undefined;
  function clearPolygon() {
    corners.value = [];
    cursor = undefined;
    redraw();
  }
  function finishPolygon() {
    const shape = polygonBounds(corners.value);
    if (!shape) return ed.notify("至少需要三个角点，边线不能交叉或重叠");
    const b = ed.make(
      tool.value === "boundary" ? "boundary" : "standing",
      shape,
    );
    Object.assign(b, shape);
    clearPolygon();
    ed.add(b);
  }
  let bending: { b: Block; mid: Point } | undefined;
  function finishCurve() {
    if (!bending) return;
    const b = bending.b;
    clearCurve();
    ed.add(b);
  }
  function clearCurve() {
    if (!bending) return;
    bending = undefined;
    tooltip.value = "";
    redraw();
  }
  function bend(p: Point) {
    if (!bending) return;
    const { b, mid } = bending;
    const next = computeCurveBend(b, mid, p);
    Object.assign(b, {
      curve: next.depth,
      layout: next.layout,
      x: next.x,
      y: next.y,
    });
    tooltip.value = next.tooltip;
    redraw();
  }
  function polygonKey(e: KeyboardInput) {
    if (bending && ["Enter", "Escape"].includes(e.key)) {
      if (e.key === "Enter") finishCurve();
      else clearCurve();
      e.preventDefault();
      return true;
    }
    if (!corners.value.length) return false;
    if (e.key === "Enter") finishPolygon();
    else if (
      e.key === "Backspace" ||
      e.key === "Delete" ||
      ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")
    ) {
      corners.value.pop();
      redraw();
    } else if (e.key === "Escape") clearPolygon();
    else return false;
    e.preventDefault();
    return true;
  }
  const seatAt = createSeatLookup();
  function hit(p: Point): HitResult | undefined {
    return hitTest(p, {
      shapes: shapes.value,
      chosen: chosen.value,
      selected: ed.selected.value,
      ringSelection: ed.ringSelection.value,
      tool: tool.value,
      scale: port.scale(),
      seatAt,
    });
  }
  let drag: Gesture | undefined;
  function downMeasure(
    base: GestureBase,
    e: PointerInput,
    p: Point,
  ): MeasureGesture {
    const d: MeasureGesture = { ...base, mode: "measure" };
    const last = measurement.value;
    if (last && !last.done) {
      d.from = last.from;
      d.secondPoint = true;
    }
    measure(d.from, p, false, e.shiftKey);
    return d;
  }
  /** 返回 null 表示按下事件已处理完毕，无需创建拖拽手势。 */
  function downBrush(
    base: GestureBase,
    e: PointerInput,
    p: Point,
    found: ReturnType<typeof hit>,
  ): Gesture | null {
    if (e.altKey) {
      if (found?.seat) ed.band.value = found.seat.band;
      return null;
    }
    sweep(p, p);
    return { ...base, mode: "brush" };
  }
  function downCreate(base: GestureBase, t: Kind, p: Point): CreateGesture {
    const draft = ed.make(t, p);
    if (t === "rows" && ed.freeRow.value)
      Object.assign(draft, {
        layout: "linear",
        curve: 0,
        rows: 1,
        cols: 1,
      });
    return { ...base, mode: "create", draft };
  }
  function downSelect(
    base: GestureBase,
    e: PointerInput,
    found: NonNullable<ReturnType<typeof hit>>,
  ): Gesture | null {
    const b = found.o.b;
    if (
      !found.bend &&
      found.vertex === undefined &&
      !found.rotate &&
      !found.corner &&
      e.shiftKey &&
      chosen.value.has(b.id)
    ) {
      ed.select(ids.value.filter((i) => i !== b.id));
      return null;
    }
    if (!chosen.value.has(b.id)) ed.select([...base.base, b.id]);

    let moving = ed.selected.value;
    if (found.bend) {
      const poses = moving
        .filter((o) => found.grip || o === b)
        .map(capturePose);
      return { ...base, mode: "bend", grip: found.grip, poses };
    }
    if (found.vertex !== undefined) {
      const poses = moving.filter((o) => o === b).map(capturePose);
      return { ...base, mode: "vertex", vertex: found.vertex, poses };
    }
    if (found.rotate) {
      const poses = moving.filter((o) => o === b).map(capturePose);
      return { ...base, mode: "rotate", poses };
    }
    if (found.corner) {
      const poses = moving.filter((o) => o === b).map(capturePose);
      return { ...base, mode: "resize", corner: found.corner, poses };
    }

    const group = new Set(chosen.value);
    for (const grid of ed.area.value.blocks)
      if (
        grid.boundaryId &&
        (group.has(grid.id) || group.has(grid.boundaryId))
      ) {
        group.add(grid.id);
        group.add(grid.boundaryId);
      }
    moving = ed.area.value.blocks.filter((o) => group.has(o.id));
    const d: MoveGesture = {
      ...base,
      mode: "move",
      poses: moving.map(capturePose),
      moving: bounds(shapes.value.filter((o) => group.has(o.b.id))),
      targets: shapes.value
        .filter((o) => !group.has(o.b.id))
        .map((o) => bounds([o])),
    };
    if (b.kind === "rows" && group.size === 1)
      d.join = joinTargets({ ...b }, ed.area.value.blocks);
    if (ed.avoid.value && moving.some((o) => o.kind === "rows"))
      d.blocked = obstacles(shapes.value, group);
    return d;
  }
  function downSeat(base: GestureBase, e: PointerInput, id: string): Gesture {
    if (ed.seatMove.value && !ed.toggleSeats && !e.shiftKey) {
      if (!chosen.value.has(id)) ed.select([id]);
      const picks = ed.picks.value;
      const originals = new Map(picks.map(({ b }) => [b, b.overrides]));
      const blocked = obstacles(shapes.value, chosen.value);
      return {
        ...base,
        mode: "seatMove",
        translateSeats: (dx, dy, restore = false) => {
          if (restore || (!dx && !dy)) {
            for (const [b, initial] of originals) b.overrides = initial;
            tooltip.value = "";
            return;
          }
          if (
            picks.some(({ b, s }) => {
              const q = world(b, s);
              return blocked({ x: q.x + dx, y: q.y + dy });
            })
          ) {
            tooltip.value = "与座位或物体重叠，保留上一个有效位置";
            return;
          }
          const next = new Map<Block, Block["overrides"]>();
          for (const [b, m] of originals) next.set(b, { ...m });
          for (const { b, s } of picks) {
            const delta = transform({ x: dx, y: dy }, -b.rotation);
            const meta = originals.get(b)![s.key] ?? {};
            next.get(b)![s.key] = {
              ...meta,
              offset: {
                x: (meta.offset?.x ?? 0) + delta.x * (b.mirrored ? -1 : 1),
                y: (meta.offset?.y ?? 0) + delta.y,
              },
            };
          }
          for (const [b, m] of next) b.overrides = m;
          tooltip.value = picks.length + " 座 · 偏移 " + dx + " / " + dy;
        },
      };
    }
    ed.select(
      (e.shiftKey || ed.toggleSeats) && chosen.value.has(id)
        ? ids.value.filter((i) => i !== id)
        : [...(ed.toggleSeats ? ids.value : base.base), id],
    );
    return { ...base, mode: "box" };
  }
  function down(e: PointerInput) {
    if (e.button > 1 || drag) return;
    clearHover();
    const p = position(e),
      t = tool.value,
      found = t === "measure" ? undefined : hit(p);
    if (bending && !space.value && e.button === 0) {
      bend(p);
      finishCurve();
      return;
    }
    const base: GestureBase = {
      from: p,
      to: p,
      screen: { x: e.clientX, y: e.clientY },
      poses: [],
      base: e.shiftKey ? ids.value : [],
      id: e.pointerId,
    };
    let d: Gesture | null;
    if (preview.value || space.value || e.button === 1 || t === "pan")
      d = { ...base, mode: "pan" };
    else if (t === "measure") d = downMeasure(base, e, p);
    else if (t === "brush") d = downBrush(base, e, p, found);
    else if (t !== "select" && t !== "seat") d = downCreate(base, t, p);
    else if (t === "select" && found) d = downSelect(base, e, found);
    else if (t === "seat" && found?.seat) d = downSeat(base, e, found.seat.id);
    else {
      ed.select(base.base);
      d = { ...base, mode: "box" };
    }
    if (!d) return;
    if (d.poses.length || d.mode === "seatMove") {
      d.tx = ed.beginTransaction(d.mode);
    }
    drag = d;
    port.capture(e.pointerId);
    redraw();
  }
  function hoverMove(e: PointerInput, p: Point) {
    if (bending) {
      bend(p);
      return;
    }
    if (tool.value === "measure" && !space.value && !preview.value) {
      port.hint("", "crosshair");
      const last = measurement.value;
      if (last && !last.done) measure(last.from, p, false, e.shiftKey);
      return;
    }
    if (corners.value.length) {
      cursor = p;
      redraw();
    }
    const h = hit(p),
      s = h?.seat;
    if (tool.value === "brush" && !preview.value && !space.value) {
      const id = e.altKey ? "" : s?.id || "";
      if (id !== hovered) {
        clearHover();
        if (id) {
          hovered = id;
          sweep(p, p);
        }
      }
    }
    const { tip, cursor: hintCursor } = hoverFeedback(h, {
      bands: plan.value.bands,
      tool: tool.value,
      preview: preview.value,
      space: space.value,
      seatMove: ed.seatMove.value,
    });
    port.hint(tip, hintCursor);
    return;
  }
  function dragBend(
    d: BendGesture,
    p: Point,
    dx: number,
    dy: number,
    e: PointerInput,
  ) {
    const result = applyBend(
      d,
      p,
      dx,
      dy,
      e.shiftKey,
      ed.area.value.blocks,
      chosen.value,
    );
    tooltip.value = result.tooltip;
    if (result.redraw) redraw();
  }
  /** 返回 true 表示本次拖拽应立即结束，不再执行后续分支与重绘。 */
  function dragVertex(d: VertexGesture, dx: number, dy: number): boolean {
    const result = applyVertex(d, dx, dy);
    tooltip.value = result.tooltip;
    return result.stop;
  }
  function dragResize(d: ResizeGesture, dx: number, dy: number): boolean {
    const result = applyResize(d, dx, dy);
    if (result.tooltip !== undefined) tooltip.value = result.tooltip;
    if (result.redraw) redraw();
    return result.stop;
  }
  function dragMove(
    d: MoveGesture,
    dx: number,
    dy: number,
    e: PointerInput,
  ): boolean {
    const result = applyMove(d, dx, dy, e, {
      snap: ed.snap.value,
      scale: port.scale(),
      metersPerUnit: plan.value.metersPerUnit,
      screenAt: port.screenAt,
    });
    if (result.tooltip !== undefined) tooltip.value = result.tooltip;
    if (result.guides) guides.value = result.guides;
    if (result.distances) distances.value = result.distances;
    if (result.stop) redraw();
    return result.stop;
  }
  function dragRotate(d: Gesture, p: Point, e: PointerInput) {
    applyRotate(d, p, e.shiftKey);
  }
  function dragShape(
    d: Gesture,
    p: Point,
    dx: number,
    dy: number,
    e: PointerInput,
  ) {
    const rect = box(d.from, p);
    if (Math.abs(dx) + Math.abs(dy) > 3) {
      if (d.mode === "box") {
        const hits = shapes.value.flatMap(({ b, list }) =>
          tool.value === "seat"
            ? list.filter((s) => rect.contains(world(b, s))).map((s) => s.id)
            : rect.contains(b)
              ? [b.id]
              : [],
        );
        ed.select([...new Set([...d.base, ...hits])]);
      }
      if (d.mode === "create") {
        const tip = applyDraftShape(
          d,
          rect,
          dx,
          dy,
          e.shiftKey,
          ed.freeRow.value,
        );
        if (tip !== undefined) tooltip.value = tip;
      }
    }
  }
  function move(e: PointerInput) {
    const p = position(e),
      d = drag;
    if (!d) {
      hoverMove(e, p);
      return;
    }
    if (d.id !== e.pointerId) return;
    if (d.mode === "measure") {
      measure(d.from, p, false, e.shiftKey);
      return;
    }
    if (d.mode === "brush") {
      sweep(d.to, p);
      d.to = p;
      return;
    }
    d.to = p;
    const dx = p.x - d.from.x,
      dy = p.y - d.from.y;
    if (d.mode === "seatMove") {
      const stay = Math.hypot(dx, dy) * port.scale() < 3;
      const delta = constrainDrag(dx, dy, e.shiftKey);
      d.translateSeats(
        stay ? 0 : Math.round(delta.x),
        stay ? 0 : Math.round(delta.y),
      );
      redraw();
      return;
    }
    if (d.mode === "pan") {
      // Keep the grabbed world point under the pointer even on a scaled canvas.
      const origin = port.origin();
      port.pan(origin.x + dx * port.scale(), origin.y + dy * port.scale());
      return;
    }
    if (d.mode === "bend") {
      dragBend(d, p, dx, dy, e);
      return;
    }
    if (d.mode === "vertex" && dragVertex(d, dx, dy)) return;
    if (d.mode === "resize" && dragResize(d, dx, dy)) return;
    if (d.mode === "move" && dragMove(d, dx, dy, e)) return;
    if (d.mode === "rotate" && (dx || dy)) dragRotate(d, p, e);
    dragShape(d, p, dx, dy, e);
    redraw();
  }
  function end(e: PointerInput) {
    if (!drag || drag.id !== e.pointerId) return;
    move(e);
    const d = drag;
    if (d.mode === "measure" && measurement.value) {
      const done =
        d.secondPoint ||
        Math.hypot(e.clientX - d.screen.x, e.clientY - d.screen.y) >= 4;
      measure(d.from, done ? position(e) : d.from, !!done, e.shiftKey);
    }
    if (
      d.mode === "move" &&
      d.blocked &&
      !e.altKey &&
      Math.hypot(d.to.x - d.from.x, d.to.y - d.from.y) * port.scale() > 3
    ) {
      const moving = shapes.value
        .filter((o) => d.poses.some(({ b }) => b.id === o.b.id))
        .flatMap(({ b, list }) => list.map((s) => world(b, s)));
      const shift = clearPosition(moving, d.blocked);
      if (!shift) {
        for (const { b, x, y, rotation } of d.poses)
          Object.assign(b, { x, y, rotation });
        ed.notify("周围空间不足，已恢复原位");
      } else if (shift.x || shift.y) {
        for (const { b } of d.poses) {
          b.x += shift.x;
          b.y += shift.y;
        }
        ed.notify("已自动避开相邻座位或物体");
      }
    }
    if (d.mode === "brush") ed.paint(new Set(touched.keys()));
    resetStroke();
    drag = undefined;
    port.release();
    tooltip.value = "";
    const draft = d.mode === "create" ? d.draft : undefined;
    if (
      (draft?.kind === "standing" || draft?.kind === "boundary") &&
      (corners.value.length ||
        Math.hypot(e.clientX - d.screen.x, e.clientY - d.screen.y) < 4)
    ) {
      const first = corners.value[0];
      if (
        first &&
        Math.hypot(first.x - d.to.x, first.y - d.to.y) * port.scale() < 10
      )
        finishPolygon();
      else {
        corners.value.push(d.to);
        cursor = d.to;
      }
    } else if (
      draft?.kind === "rows" &&
      ed.freeRow.value &&
      ed.curveRow.value
    ) {
      const b = draft;
      if (b.cols < 3) ed.notify("请至少拖出三个座位再设置弧度");
      else {
        bending = { b, mid: { x: b.x, y: b.y } };
        tooltip.value = "移动鼠标调整弧度 · 单击确认 · Esc 取消";
      }
    } else if (draft) ed.add(draft);
    if (d.tx?.active) d.tx.commit();
    redraw();
  }
  function cancel() {
    clearCurve();
    clearMeasure();
    resetStroke();
    if (!drag) return;
    const activeDrag = drag;
    drag = undefined;
    if (activeDrag.tx?.active) {
      activeDrag.tx.cancel();
    } else {
      if (activeDrag.mode === "seatMove") activeDrag.translateSeats(0, 0, true);
      for (const { b, ...pose } of activeDrag.poses) Object.assign(b, pose);
    }
    tooltip.value = "";
    port.release();
    redraw();
  }

  function setAlt(altKey: boolean) {
    const p = drag?.mode === "move" ? drag.last : undefined;
    if (!p || p.altKey === altKey) return;
    move({
      clientX: p.clientX,
      clientY: p.clientY,
      button: p.button,
      pointerId: p.pointerId,
      shiftKey: p.shiftKey,
      altKey,
    });
  }
  return {
    setAlt,
    hit,
    measurement,
    clearMeasure,
    down,
    move,
    end,
    cancel,
    clearHover,
    clearPolygon,
    finishPolygon,
    polygonKey,
    space,
    tooltip,
    distances,
    brushing,
    corners,
    guides,
    touched,
    clearCurve,
    get draft() {
      return bending?.b ?? (drag?.mode === "create" ? drag.draft : undefined);
    },
    get cursor() {
      return cursor;
    },
    get hovered() {
      return hovered;
    },
    get drag() {
      return drag;
    },
    busy: () => !!drag,
  };
}
