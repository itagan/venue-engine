import { constrainDrag } from "./editor-input";
import {
  capacity,
  fanCenter,
  placeFan,
  fanControls,
  fanTips,
  type FanGrip,
  type Shape,
  type Seat,
  type Kind,
  type Block,
  obstacles,
  clearPosition,
  joinTargets,
  reshapeFan,
  overlapsFan,
} from "@itagan/venue-placement";
import {
  createSeatLookup,
  pointDistance,
  polygonBounds,
  polygonPoints,
  inside,
  world,
  local,
  pointerRotation,
  type Point,
  transform,
} from "@itagan/venue-geometry";
import { align, bounds, box, type Guide } from "./guides";

type Value<T> = { value: T };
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
  snapshot(): string;
  commit(before: string): void;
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
    const depth = Math.max(
      -200,
      Math.min(
        200,
        Math.round(
          transform({ x: p.x - mid.x, y: p.y - mid.y }, -b.rotation).y,
        ),
      ),
    );
    const shift = transform({ x: 0, y: depth }, b.rotation);
    Object.assign(b, {
      curve: depth,
      layout: depth ? "arc" : "linear",
      x: mid.x + shift.x,
      y: mid.y + shift.y,
    });
    tooltip.value = b.cols + " 座 · 弧深 " + depth + " · 单击或回车确认";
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
  function hit(p: Point) {
    const stack = [...shapes.value].reverse();
    // Handles stay reachable even where two groups overlap.
    for (const o of stack) {
      if (!chosen.value.has(o.b.id)) continue;
      const q = local(o.b, p);
      if (o.b.ellipse) {
        if (
          Math.hypot(q.x, q.y - (o.b.rows - 1) * o.b.step - 14 / port.scale()) <
          10 / port.scale()
        )
          return { o, corner: { x: 0, y: 1 } };
        if (Math.hypot(q.x, q.y + 26 / port.scale()) < 10 / port.scale())
          return { o, rotate: true };
        continue;
      }
      if (o.b.layout === "fan") {
        if (
          tool.value === "select" &&
          (chosen.value.size === 1 ||
            (ed.ringSelection.value && ed.selected.value[0] === o.b))
        ) {
          const controls = fanControls(o.b, 1 / port.scale());
          const grip = (Object.keys(controls) as FanGrip[]).find(
            (k) =>
              (chosen.value.size === 1 || (k !== "left" && k !== "right")) &&
              Math.hypot(q.x - controls[k].x, q.y - controls[k].y) <
                10 / port.scale(),
          );
          if (grip) return { o, grip, bend: true };
        }
        continue;
      }
      if (
        o.handle &&
        Math.hypot(q.x - o.handle.x, q.y - o.handle.y) <
          Math.max(10, 9 / port.scale())
      )
        return { o, bend: true };
      const vertex = polygonPoints(o.b)?.findIndex(
        (v) => Math.hypot(v.x - q.x, v.y - q.y) < 8 / port.scale(),
      );
      if (vertex !== undefined && vertex >= 0) return { o, vertex };
      if (Math.hypot(q.x, q.y - o.cy + o.h / 2 + 19) < 10)
        return { o, rotate: true };
      if (
        !o.b.path &&
        !o.b.boundaryId &&
        Math.abs(Math.abs(q.x) - o.w / 2) < 7 &&
        Math.abs(Math.abs(q.y - o.cy) - o.h / 2) < 7
      )
        return { o, corner: { x: Math.sign(q.x), y: Math.sign(q.y - o.cy) } };
    }
    for (const o of stack) {
      const q = local(o.b, p);
      if (Math.abs(q.x) > o.w / 2 || Math.abs(q.y - o.cy) > o.h / 2) continue;
      const polygon = polygonPoints(o.b);
      if (polygon && !inside(polygon, q)) continue;
      const seat = seatAt(o, q);
      if (!seat && o.clipped) continue;
      if (
        !seat &&
        (o.b.layout === "fan" || o.b.ellipse) &&
        o.list.length &&
        !o.list.some(
          (s) =>
            Math.hypot(s.x - q.x, s.y - q.y) <
            Math.max(o.b.gap, o.b.step) * 0.8,
        )
      )
        continue;
      if ((tool.value !== "seat" && tool.value !== "brush") || seat)
        return { o, seat, rotate: false };
    }
  }
  type GesturePose = {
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
  type GestureBase = {
    from: Point;
    to: Point;
    before: string;
    screen: Point;
    poses: GesturePose[];
    base: string[];
    id: number;
  };
  type MeasureGesture = GestureBase & {
    mode: "measure";
    secondPoint?: boolean;
  };
  type CreateGesture = GestureBase & { mode: "create"; draft: Block };
  type BendGesture = GestureBase & { mode: "bend"; grip?: FanGrip };
  type VertexGesture = GestureBase & { mode: "vertex"; vertex: number };
  type ResizeGesture = GestureBase & { mode: "resize"; corner: Point };
  type MoveGesture = GestureBase & {
    mode: "move";
    last?: PointerInput;
    join?: ReturnType<typeof joinTargets>;
    moving?: ReturnType<typeof bounds>;
    targets?: ReturnType<typeof bounds>[];
    blocked?: ReturnType<typeof obstacles>;
  };
  type SeatMoveGesture = GestureBase & {
    mode: "seatMove";
    translateSeats: (dx: number, dy: number, restore?: boolean) => void;
  };
  type Gesture =
    | (GestureBase & { mode: "pan" | "box" | "rotate" | "brush" })
    | MeasureGesture
    | CreateGesture
    | BendGesture
    | VertexGesture
    | ResizeGesture
    | MoveGesture
    | SeatMoveGesture;
  let drag: Gesture | undefined;
  function capturePose(b: Block): GesturePose {
    return {
      b,
      x: b.x,
      y: b.y,
      rotation: b.rotation,
      w: b.w,
      h: b.h,
      rows: b.rows,
      cols: b.cols,
      curve: b.curve,
      gap: b.gap,
      fanAngle: b.fanAngle,
      layout: b.layout,
      ...(b.polygon ? { polygon: b.polygon } : {}),
    };
  }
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
      before: t === "measure" ? "" : ed.snapshot(),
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
    const tip = h?.grip
      ? fanTips[h.grip]
      : s && h
        ? [
            h.o.b.section || h.o.b.name,
            (s.row ? s.row + " 排 " : "") + s.num + " 座",
            plan.value.bands.find((v) => v.id === s.band)?.name,
            s.companion ? "陪同座位" : s.accessible ? "轮椅位" : "",
            s.note,
          ]
            .filter(Boolean)
            .join(" · ")
        : "";
    port.hint(
      tip,
      preview.value || space.value || tool.value === "pan"
        ? "grab"
        : s && tool.value === "seat" && ed.seatMove.value
          ? "move"
          : tool.value !== "select"
            ? "crosshair"
            : h?.grip
              ? "grab"
              : h?.bend
                ? "ns-resize"
                : h?.vertex !== undefined
                  ? "crosshair"
                  : h?.corner
                    ? h.corner.x === h.corner.y
                      ? "nwse-resize"
                      : "nesw-resize"
                    : h?.rotate
                      ? "crosshair"
                      : h
                        ? "move"
                        : "default",
    );
    return;
  }
  function dragBend(
    d: BendGesture,
    p: Point,
    dx: number,
    dy: number,
    e: PointerInput,
  ) {
    const { b, ...start } = d.poses[0];
    const { curve } = start;
    const diff = transform({ x: dx, y: dy }, -b.rotation);
    if (d.grip) {
      try {
        const next = reshapeFan(
          { ...b, ...start },
          d.grip,
          d.from,
          p,
          e.shiftKey,
        );
        const updates = d.poses.map(({ b: target, ...pose }, i) => {
          if (!i) return next;
          const projected = {
            ...target,
            ...pose,
            rows: next.rows,
            cols: next.cols,
          };
          placeFan(
            projected,
            fanCenter(next),
            pose.rotation + next.rotation - start.rotation,
          );
          return projected;
        });
        const others = ed.area.value.blocks.filter(
          (other) => !chosen.value.has(other.id),
        );
        if (
          updates.some((candidate) =>
            others.some((other) => overlapsFan(candidate, other)),
          )
        ) {
          tooltip.value = "已到相邻看台边界";
          return;
        }
        updates.forEach((update, i) => Object.assign(d.poses[i].b, update));
        tooltip.value =
          (d.grip === "turn"
            ? "旋转 " + b.rotation.toFixed(1)
            : "扇形 · " + Number((b.fanAngle ?? 90).toFixed(2))) +
          "° · " +
          b.rows +
          " 排 · 首排 " +
          b.cols +
          " 座 · 共 " +
          capacity(b) * updates.length +
          " 座";
      } catch (error) {
        tooltip.value = (error as Error).message;
      }
    } else {
      b.curve = Math.max(-200, Math.min(200, Math.round(curve - diff.y)));
      if (diff.y || b.layout !== undefined)
        b.layout = b.curve ? "arc" : "linear";
      tooltip.value = "弧深 " + b.curve;
    }
    redraw();
    return;
  }
  /** 返回 true 表示本次拖拽应立即结束，不再执行后续分支与重绘。 */
  function dragVertex(d: VertexGesture, dx: number, dy: number): boolean {
    const { b, x, y, w, h, polygon } = d.poses[0];
    const direction = b.mirrored ? -1 : 1;
    const vertices = polygon!.map((v) => ({ x: v.x * w, y: v.y * h }));
    const delta = transform({ x: dx, y: dy }, -b.rotation);
    vertices[d.vertex].x += delta.x * direction;
    vertices[d.vertex].y += delta.y;
    const bounds = polygonBounds(vertices);
    if (!bounds) {
      tooltip.value = "边线不能交叉，保留最近的有效位置";
      return true;
    }
    tooltip.value = "";
    const shift = transform(
      { x: bounds.x * direction, y: bounds.y },
      b.rotation,
    );
    Object.assign(b, bounds, { x: x + shift.x, y: y + shift.y });
    return false;
  }
  function dragResize(d: ResizeGesture, dx: number, dy: number): boolean {
    const { b, w, h, rows, cols, x, y } = d.poses[0];
    const delta = transform({ x: dx, y: dy }, -b.rotation);
    const sx = d.corner.x,
      sy = d.corner.y;
    if (b.kind === "rows") {
      const n = Math.min(
        150,
        Math.max(1, cols + Math.round((delta.x * sx) / b.gap)),
      );
      const r = Math.min(
        100,
        Math.max(1, rows + Math.round((delta.y * sy) / b.step)),
      );
      if (capacity({ ...b, cols: n, rows: r }) > 15000) {
        tooltip.value = "单组座位超过 15,000，请分区绘制";
        return true;
      }
      b.cols = n;
      b.rows = r;
      if (b.ellipse) {
        tooltip.value = "椭圆 · " + r + " 排 · " + capacity(b) + " 座";
        redraw();
        return true;
      }
      tooltip.value =
        b.layout === "fan"
          ? r + " 排 · 首排 " + n + " 座 · 共 " + capacity(b) + " 座"
          : r + " 排 × " + n + " 座";
      const offset = transform(
        {
          x: ((n - cols) * b.gap * sx) / 2,
          y: ((r - rows) * b.step * sy) / 2,
        },
        b.rotation,
      );
      b.x = x + offset.x;
      b.y = y + offset.y;
    } else if (b.kind === "table" && b.tableShape !== "rect") {
      b.w = Math.min(
        500,
        Math.max(32, Math.round(w + delta.x * sx + delta.y * sy)),
      );
    } else {
      b.w = Math.min(5000, Math.max(24, Math.round(w + delta.x * sx)));
      b.h = Math.min(5000, Math.max(24, Math.round(h + delta.y * sy)));
      const offset = transform(
        { x: ((b.w - w) * sx) / 2, y: ((b.h - h) * sy) / 2 },
        b.rotation,
      );
      b.x = x + offset.x;
      b.y = y + offset.y;
    }
    return false;
  }
  function dragMove(
    d: MoveGesture,
    dx: number,
    dy: number,
    e: PointerInput,
  ): boolean {
    if (!d.moving || !d.targets) return false;
    d.last = e;
    const delta = constrainDrag(dx, dy, e.shiftKey);
    if (d.join) {
      const { b, x, y, rotation } = d.poses[0];
      const joint =
        ed.snap.value &&
        !e.altKey &&
        !delta.axis &&
        Math.hypot(dx, dy) * port.scale() > 3
          ? d.join({ x: x + dx, y: y + dy }, Math.min(48, 14 / port.scale()))
          : null;
      tooltip.value = "";
      if (joint) {
        Object.assign(b, {
          x: joint.x,
          y: joint.y,
          rotation: joint.rotation,
        });
        guides.value = [{ from: joint.from, to: joint.to, seam: true }];
        distances.value = [];
        tooltip.value = "已吸附 · " + joint.name + " · Alt 取消拼接";
        redraw();
        return true;
      }
      b.rotation = rotation;
    }
    const result =
      ed.snap.value && !e.altKey && (dx || dy)
        ? align(
            d.moving,
            d.targets,
            { x: delta.x, y: delta.y },
            6 / port.scale(),
            delta.axis,
          )
        : { delta, guides: [] };
    guides.value = result.guides;
    distances.value = result.guides.flatMap((g) => {
      if (!g.gap) return [];
      const p = port.screenAt((g.from.x + g.to.x) / 2, (g.from.y + g.to.y) / 2);
      return [
        {
          x: p.x,
          y: p.y,
          value: (g.gap * plan.value.metersPerUnit).toFixed(2) + " m",
        },
      ];
    });
    for (const { b, x, y } of d.poses) {
      b.x = x + result.delta.x;
      b.y = y + result.delta.y;
    }
    return false;
  }
  function dragRotate(d: Gesture, p: Point, e: PointerInput) {
    for (const { b, x, y, rotation } of d.poses) {
      b.rotation =
        -Math.round(
          (pointerRotation(
            { x, z: y, rotationY: (-rotation * Math.PI) / 180 },
            { x: d.from.x, z: d.from.y },
            { x: p.x, z: p.y },
            e.shiftKey,
          ) *
            1800) /
            Math.PI,
        ) / 10;
    }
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
        const b = d.draft;
        b.x = rect.x + rect.w / 2;
        b.y = rect.y + rect.h / 2;
        if (b.kind === "rows" && ed.freeRow.value) {
          const angle = Math.atan2(dy, dx);
          const degrees = (angle * 180) / Math.PI;
          b.rotation = e.shiftKey
            ? Math.round(degrees / 15) * 15
            : Math.round(degrees * 10) / 10;
          b.cols = Math.min(150, 1 + Math.round(Math.hypot(dx, dy) / b.gap));
          const center = transform(
            { x: ((b.cols - 1) * b.gap) / 2, y: 0 },
            b.rotation,
          );
          b.x = d.from.x + center.x;
          b.y = d.from.y + center.y;
          tooltip.value = b.cols + " 座 · " + b.rotation + "°";
        } else if (b.kind === "rows") {
          b.cols = Math.min(150, 1 + Math.floor(rect.w / b.gap));
          b.rows = Math.min(100, 1 + Math.floor(rect.h / b.step));
          if (b.layout === "fan") while (capacity(b) > 15000) b.rows--;
          // Snap the opposite edge to the pitch, keeping the pressed seat fixed.
          else if (!b.curve) {
            b.x = d.from.x + (Math.sign(dx) * (b.cols - 1) * b.gap) / 2;
            b.y = d.from.y + (Math.sign(dy) * (b.rows - 1) * b.step) / 2;
          }
          tooltip.value =
            b.layout === "fan"
              ? b.rows + " 排 · " + b.cols + " 起 · " + capacity(b) + " 座"
              : b.rows + " 排 × " + b.cols + " 座";
        } else {
          b.w = Math.min(
            b.kind === "table" ? 500 : 5000,
            Math.max(
              38,
              Math.round(
                b.kind === "table" ? Math.max(rect.w, rect.h) : rect.w,
              ),
            ),
          );
          b.h = Math.min(5000, Math.max(24, Math.round(rect.h)));
        }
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
    if (d.poses.length || d.mode === "seatMove") ed.commit(d.before);
    redraw();
  }
  function cancel() {
    clearCurve();
    clearMeasure();
    resetStroke();
    if (!drag) return;
    if (drag.mode === "seatMove") drag.translateSeats(0, 0, true);
    for (const { b, ...pose } of drag.poses) Object.assign(b, pose);
    drag = undefined;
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
