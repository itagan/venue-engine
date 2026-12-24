import { remember, restore } from "./history";
import { createGeometryCache } from "./editor-geometry-cache";
import {
  diffPlanChanges,
  reconcilePlanBlocks,
  type EditorChangeSet,
  type EditorTransaction,
} from "./changeset";
import {
  computeAlignShifts,
  computeTierUpdates,
  validateFanSection,
} from "./stands";
import {
  synchronizeFills,
  clearPosition,
  obstacles,
  stadiumLayers,
  type StadiumOptions,
  uniformRing,
  buildStands,
  ringTemplate,
  type RingOptions,
} from "@itagan/venue-placement";
import {
  uid,
  resetSeatIds,
  seats,
  inside,
  local,
  polygonPoints,
  world,
  fanCenter,
  block,
  capacity,
  VenueError,
  type Layout,
  type Kind,
  type Plan,
  type Block,
  type Point,
  type Override,
} from "@itagan/venue-model";
import { type Cell, type StateFactory, plainState } from "./state";
type EditorEvent = "change" | "selectionChange" | "toolChange" | "areaChange";
export interface FanSection {
  rows: number;
  firstRowSeats: number;
  angle: number;
  x?: number;
  y?: number;
}

export interface EditorOptions {
  toggleSeats?: boolean;
  state?: StateFactory;
  notify?: (message: string) => void;
}
export const tools = [
  "select",
  "seat",
  "brush",
  "pan",
  "rows",
  "table",
  "standing",
  "stage",
  "text",
  "measure",
  "boundary",
] as const;
export type Tool = (typeof tools)[number];
// Preserve the named type in emitted declarations across clean and warm builds.
type ToolCell = Cell<Tool>;
export const names = {
  rows: "座位排",
  table: "桌位",
  standing: "站立区",
  boundary: "分区边界",
  stage: "舞台或物体",
  text: "文本标签",
};
export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}
export function createEditor(data: Plan, options: EditorOptions = {}) {
  const state = options.state ?? plainState;
  const { ref, computed } = state;
  const listeners = new Map<
    EditorEvent,
    Set<(change?: EditorChangeSet) => void>
  >();
  let lastChangeValue: EditorChangeSet | undefined;
  function on(
    event: "change",
    fn: (change?: EditorChangeSet) => void,
  ): () => void;
  function on(
    event: Exclude<EditorEvent, "change">,
    fn: () => void,
  ): () => void;
  function on(
    event: EditorEvent,
    fn: (change?: EditorChangeSet) => void,
  ): () => void {
    const set = listeners.get(event) ?? new Set();
    listeners.set(event, set);
    set.add(fn);
    return () => {
      set.delete(fn);
    };
  }
  function emit(event: EditorEvent, change?: EditorChangeSet) {
    listeners.get(event)?.forEach((fn) => fn(change));
  }
  function notify(message: string) {
    options.notify?.(message);
  }
  function select(next: string[]) {
    ids.value = next;
    emit("selectionChange");
  }

  const freeRow = ref(false),
    curveRow = ref(false),
    seatMove = ref(false),
    avoid = ref(false);
  const repeat = ref(false);
  const layout = ref<Layout>("linear"),
    brush = ref<"seat" | "row" | "block">("seat"),
    snap = ref(true);
  const brushCount = ref(0);
  function assignBlock(b: Block, id: string) {
    b.band = id;
    if (b.rowBands) b.rowBands = {};
    const next: Record<string, Override> = {};
    let changed = false;
    for (const [key, meta] of Object.entries(b.overrides)) {
      if ("band" in meta) {
        const copy = { ...meta };
        delete copy.band;
        next[key] = copy;
        changed = true;
      } else {
        next[key] = meta;
      }
    }
    if (changed) b.overrides = next;
  }
  function paint(touched: Set<string>) {
    if (!touched.size) return;
    edit(() => {
      for (const { b, list } of shapes.value) {
        const hits = list.filter((s) => touched.has(s.id));
        if (!hits.length) continue;
        if (brush.value === "block") {
          assignBlock(b, band.value);
          continue;
        }
        if (brush.value === "row") {
          const rows = new Set(hits.map((s) => s.key.split("-")[0]));
          const bands = { ...b.rowBands };
          for (const r of rows) bands[r] = band.value;
          b.rowBands = bands;
          const next: Record<string, Override> = {};
          let changed = false;
          for (const [key, meta] of Object.entries(b.overrides)) {
            if (rows.has(key.split("-")[0]) && "band" in meta) {
              const copy = { ...meta };
              delete copy.band;
              next[key] = copy;
              changed = true;
            } else {
              next[key] = meta;
            }
          }
          if (changed) b.overrides = next;
          continue;
        }
        const patch: Record<string, Override> = {};
        for (const s of hits)
          if (s.band !== band.value)
            patch[s.key] = { ...b.overrides[s.key], band: band.value };
        if (Object.keys(patch).length)
          b.overrides = { ...b.overrides, ...patch };
      }
    });
    brushCount.value = touched.size;
  }
  const plan = ref(clone(data));
  const index = ref(0),
    area = computed(() => plan.value.areas[index.value]);
  const tool: ToolCell = ref<Tool>("select"),
    ids = ref<string[]>([]),
    band = ref(plan.value.bands[1]?.id || plan.value.bands[0].id);
  const preview = ref(false);
  const shapeFor = createGeometryCache();
  const shapes = computed(() => area.value.blocks.map(shapeFor));
  // The selection is replaced atomically. Reuse the set even without computed caching.
  let lastIds: string[] | undefined;
  let selection: Set<string>;
  const chosen = computed(() => {
    if (ids.value !== lastIds) {
      lastIds = ids.value;
      selection = new Set(lastIds);
    }
    return selection;
  });
  const selected = computed(() =>
    area.value.blocks.filter((b) => chosen.value.has(b.id)),
  );
  const ringSelection = computed(() => uniformRing(selected.value));
  const current = computed(() =>
    selected.value.length === 1 ? selected.value[0] : undefined,
  );
  const picks = computed(() =>
    shapes.value.flatMap(({ b, list }) =>
      list.filter((s) => chosen.value.has(s.id)).map((s) => ({ b, s })),
    ),
  );
  function expandSeats(scope: "row" | "block" | "section" | "style") {
    if (
      scope !== "row" &&
      scope !== "block" &&
      scope !== "section" &&
      scope !== "style"
    )
      throw new VenueError(
        "INVALID_ARGUMENT",
        `Unknown expandSeats scope: ${String(scope)}`,
      );
    if (tool.value !== "seat" || !picks.value.length) return;
    type Picked = (typeof picks.value)[number];
    function key(b: Block, s: Picked["s"]) {
      switch (scope) {
        case "row":
          return b.id + "/" + s.rowIndex;
        case "block":
          return b.id;
        case "section":
          return (b.section || b.name).trim();
        case "style":
          return s.band;
      }
    }
    const keys = new Set(picks.value.map(({ b, s }) => key(b, s)));
    select(
      shapes.value.flatMap(({ b, list }) =>
        list.filter((s) => keys.has(key(b, s))).map((s) => s.id),
      ),
    );
  }
  const activeBand = computed(() => {
    const set = new Set(
      tool.value === "seat"
        ? picks.value.map((o) => o.s.band)
        : shapes.value
            .filter(
              (o) =>
                chosen.value.has(o.b.id) &&
                ["rows", "table", "standing"].includes(o.b.kind),
            )
            .flatMap((o) =>
              o.list.length ? o.list.map((s) => s.band) : [o.b.band],
            ),
    );
    return !ids.value.length ? band.value : set.size === 1 ? [...set][0] : "";
  });
  const stats = computed(() => {
    const counts: Record<string, number> = {};
    let total = 0,
      standing = 0;
    const areas = plan.value.areas.map((a, i) => {
      let n = 0;
      for (const { list, b } of i === index.value
        ? shapes.value
        : a.blocks.map(shapeFor)) {
        if (b.kind === "standing") standing += b.capacity;
        n += list.length;
        for (const s of list) counts[s.band] = (counts[s.band] || 0) + 1;
      }
      total += n;
      return n;
    });
    return { counts, areas, total, standing };
  });
  // Reactive hosts reuse the serialized plan across dirty checks, history and save.
  // The headless state factory recomputes on read, including external mutations.
  const serialized = computed(() => JSON.stringify(plan.value));
  const saved = ref(serialized.value),
    dirty = computed(() => saved.value !== serialized.value);
  const past = ref<string[]>([]),
    future = ref<string[]>([]);
  const serializeState = () =>
    '{"plan":' +
    serialized.value +
    ',"index":' +
    JSON.stringify(index.value) +
    ',"band":' +
    JSON.stringify(band.value) +
    "}";
  function shallowPlan(p: Plan): Plan {
    return {
      ...p,
      bands: p.bands.map((b) => ({ ...b })),
      areas: p.areas.map((a) => ({
        ...a,
        blocks: a.blocks.map((b) => ({ ...b })),
      })),
    };
  }
  let lastSnapshotText = "";
  let lastSnapshotShallow: Plan | undefined;
  const snapshot = () => {
    const text = serializeState();
    lastSnapshotText = text;
    lastSnapshotShallow = shallowPlan(plan.value);
    return text;
  };
  let activeTransaction = false;
  let txToken = 0;
  function assertNoActiveTransaction(label?: string) {
    if (activeTransaction) {
      throw new VenueError(
        "CONFLICT",
        "已有进行中的编辑事务",
        label !== undefined ? { label } : undefined,
      );
    }
  }
  function commitInternal(
    before: string,
    beforeShallow?: Plan,
    label?: string,
  ): EditorChangeSet | undefined {
    let previous: { plan: Plan; index: number; band: string } | undefined;
    if (plan.value.areas.some((a) => a.blocks.some((b) => b.boundaryId))) {
      previous = JSON.parse(before) as {
        plan: Plan;
        index: number;
        band: string;
      };
      try {
        synchronizeFills(plan.value, previous.plan);
      } catch (error) {
        const restored = reconcilePlanBlocks(plan.value, previous.plan);
        const change = diffPlanChanges(plan.value, restored, "cancel", label);
        plan.value = restored;
        index.value = previous.index;
        band.value = previous.band;
        lastChangeValue = change;
        notify((error as Error).message);
        emit("change", change);
        return undefined;
      }
    }
    if (before === serializeState()) return undefined;
    let change: EditorChangeSet;
    if (beforeShallow && !previous) {
      change = diffPlanChanges(beforeShallow, plan.value, "commit", label);
      if (
        change.kind === "meta" &&
        change.areaIds.length === 0 &&
        change.blockIds.length === 0
      ) {
        previous = JSON.parse(before) as {
          plan: Plan;
          index: number;
          band: string;
        };
        change = diffPlanChanges(previous.plan, plan.value, "commit", label);
      }
    } else {
      previous ??= JSON.parse(before) as {
        plan: Plan;
        index: number;
        band: string;
      };
      change = diffPlanChanges(previous.plan, plan.value, "commit", label);
    }
    remember(past.value, before);
    future.value = [];
    lastChangeValue = change;
    emit("change", change);
    return change;
  }
  function commit(before: string, label?: string): EditorChangeSet | undefined {
    assertNoActiveTransaction(label);
    const cached =
      before === lastSnapshotText ? lastSnapshotShallow : undefined;
    return commitInternal(before, cached, label);
  }
  function edit(fn: () => void) {
    assertNoActiveTransaction();
    const before = serializeState();
    const beforeShallow = shallowPlan(plan.value);
    fn();
    commitInternal(before, beforeShallow);
  }
  function beginTransaction(label?: string): EditorTransaction {
    assertNoActiveTransaction(label);
    activeTransaction = true;
    const token = ++txToken;
    let active = true;
    const isActive = () => active && activeTransaction && txToken === token;
    const beforeSnapshot = serializeState();
    const baseShallow = shallowPlan(plan.value);
    let baseFull: Plan | undefined;
    return {
      get active() {
        return isActive();
      },
      ...(label !== undefined ? { label } : {}),
      preview(fn: () => void) {
        if (!isActive()) {
          throw new VenueError("INVALID_ARGUMENT", "编辑事务已结束");
        }
        fn();
        let change = diffPlanChanges(
          baseFull ?? baseShallow,
          plan.value,
          "preview",
          label,
        );
        if (
          !baseFull &&
          change.kind === "meta" &&
          change.areaIds.length === 0 &&
          change.blockIds.length === 0 &&
          beforeSnapshot !== serializeState()
        ) {
          baseFull = (
            JSON.parse(beforeSnapshot) as {
              plan: Plan;
              index: number;
              band: string;
            }
          ).plan;
          change = diffPlanChanges(baseFull, plan.value, "preview", label);
        }
        lastChangeValue = change;
        emit("change", change);
      },
      commit() {
        if (!isActive()) {
          throw new VenueError("INVALID_ARGUMENT", "编辑事务已结束");
        }
        active = false;
        activeTransaction = false;
        return commitInternal(beforeSnapshot, baseFull ?? baseShallow, label);
      },
      cancel() {
        if (!isActive()) return;
        active = false;
        activeTransaction = false;
        const previous = JSON.parse(beforeSnapshot) as {
          plan: Plan;
          index: number;
          band: string;
        };
        const restored = reconcilePlanBlocks(plan.value, previous.plan);
        const change = diffPlanChanges(plan.value, restored, "cancel", label);
        plan.value = restored;
        index.value = previous.index;
        band.value = previous.band;
        lastChangeValue = change;
        emit("change", change);
      },
    };
  }
  function choose(t: Tool = "select") {
    select([]);
    brushCount.value = 0;
    tool.value = t;
    emit("toolChange");
  }
  function history(redo = false) {
    assertNoActiveTransaction();
    const from = redo ? future : past,
      to = redo ? past : future;
    if (!from.value.length) return;
    const beforePlan = plan.value;
    remember(to.value, serializeState());
    const r = JSON.parse(restore(from.value)) as {
      plan: Plan;
      index: number;
      band: string;
    };
    const restoredPlan = reconcilePlanBlocks(beforePlan, r.plan);
    const change = diffPlanChanges(
      beforePlan,
      restoredPlan,
      redo ? "redo" : "undo",
    );
    const previousArea = area.value.id;
    plan.value = restoredPlan;
    index.value = r.index;
    band.value = r.band;
    choose(tool.value === "brush" ? "brush" : "select");
    lastChangeValue = change;
    if (previousArea !== area.value.id) emit("areaChange");
    emit("change", change);
  }
  function open(p: Plan, fresh = false) {
    activeTransaction = false;
    txToken++;
    lastSnapshotText = "";
    lastSnapshotShallow = undefined;
    const beforePlan = plan.value;
    const nextPlan = clone(p);
    const change = diffPlanChanges(beforePlan, nextPlan, "open");
    plan.value = nextPlan;
    index.value = 0;
    band.value = p.bands[1]?.id || p.bands[0].id;
    saved.value = fresh ? "" : JSON.stringify(p);
    past.value = [];
    future.value = [];
    choose();
    preview.value = false;
    lastChangeValue = change;
    emit("areaChange");
    emit("change", change);
  }
  function markSaved() {
    saved.value = serialized.value;
  }
  function exportPlan() {
    return clone(plan.value);
  }
  function switchArea(i: number) {
    if (!plan.value.areas[i]) return;
    index.value = i;
    choose();
    emit("areaChange");
  }
  function moveArea(id: string) {
    const dest = plan.value.areas.findIndex((a) => a.id === id);
    if (dest < 0 || dest === index.value || !selected.value.length) return;
    const moving = selected.value.slice();
    edit(() => {
      area.value.blocks = area.value.blocks.filter(
        (b) => !chosen.value.has(b.id),
      );
      plan.value.areas[dest].blocks.push(...moving);
      switchArea(dest);
      select(moving.map((b) => b.id));
    });
    notify("已移至 " + area.value.name + "，保留原位置与样式组");
  }
  function newArea(copy = false) {
    edit(() => {
      const a = copy
        ? clone(area.value)
        : { id: uid(), name: "", elevation: 0, blocks: [] };
      a.id = uid();
      a.name = unique(
        copy ? area.value.name : "区域",
        plan.value.areas,
        copy ? 2 : 1,
      );
      const ids = new Map(a.blocks.map((b) => [b.id, uid()]));
      for (const b of a.blocks) {
        b.id = ids.get(b.id)!;
        resetSeatIds(b);
        if (b.boundaryId) b.boundaryId = ids.get(b.boundaryId);
      }
      plan.value.areas.push(a);
      switchArea(plan.value.areas.length - 1);
    });
  }
  function dropArea() {
    if (plan.value.areas.length > 1)
      edit(() => {
        plan.value.areas.splice(index.value, 1);
        switchArea(0);
      });
  }
  function unique(name: string, items: { name: string }[], i = 1) {
    while (items.some((b) => b.name === name + " " + i)) i++;
    return name + " " + i;
  }
  function reorder(kind: "areas" | "bands", from: number, to: number) {
    const list = plan.value[kind];
    if (!list[from] || !list[to] || from === to) return;
    const active = area.value.id;
    edit(() => {
      const move = <T>(items: T[]) =>
        items.splice(to, 0, items.splice(from, 1)[0]);
      if (kind === "areas") {
        move(plan.value.areas);
        index.value = plan.value.areas.findIndex((a) => a.id === active);
      } else move(plan.value.bands);
    });
  }
  function addBand(label = "样式组") {
    edit(() => {
      band.value = uid();
      plan.value.bands.push({
        id: band.value,
        name: unique(label, plan.value.bands),
        color: ["#b45c93", "#bc8a32", "#5073cc", "#688e49"][
          plan.value.bands.length % 4
        ],
      });
    });
  }
  function canDropBand(id: string) {
    return (
      plan.value.bands.length > 1 &&
      !stats.value.counts[id] &&
      !plan.value.areas.some((a) =>
        a.blocks.some((b) => b.kind === "standing" && b.band === id),
      )
    );
  }
  function dropBand(id: string) {
    if (!canDropBand(id))
      return notify("请保留至少一个样式组，并先移走关联座位或站区");
    edit(() => {
      plan.value.bands = plan.value.bands.filter((b) => b.id !== id);
      if (band.value === id) band.value = plan.value.bands[0].id;
      for (const a of plan.value.areas)
        for (const b of a.blocks) {
          if (b.band === id) b.band = band.value;
          if (b.rowBands)
            b.rowBands = Object.fromEntries(
              Object.entries(b.rowBands).filter(([, v]) => v !== id),
            );
          const next: Record<string, Override> = {};
          let ovChanged = false;
          for (const [key, meta] of Object.entries(b.overrides)) {
            if (meta.band === id) {
              const copy = { ...meta };
              delete copy.band;
              next[key] = copy;
              ovChanged = true;
            } else {
              next[key] = meta;
            }
          }
          if (ovChanged) b.overrides = next;
        }
    });
  }
  function boundarySeats(b: Block) {
    if (b.kind !== "boundary") return [];
    const polygon = polygonPoints(b);
    return shapes.value.flatMap(({ b: block, list }) =>
      list
        .filter((s) => {
          const p = local(b, world(block, s));
          return polygon
            ? inside(polygon, p)
            : Math.abs(p.x) <= b.w / 2 && Math.abs(p.y) <= b.h / 2;
        })
        .map((s) => s.id),
    );
  }
  function patchSeats(change: Override) {
    const patches = new Map<Block, Record<string, Override>>();
    for (const { s, b } of picks.value) {
      let patch = patches.get(b);
      if (!patch) {
        patch = { ...b.overrides };
        patches.set(b, patch);
      }
      patch[s.key] = { ...patch[s.key], ...change };
    }
    patches.forEach((ov, b) => (b.overrides = ov));
  }
  function applyBand(id: string) {
    if (!ids.value.length) {
      band.value = id;
      return;
    }
    edit(() => {
      if (tool.value === "seat") patchSeats({ band: id });
      else
        for (const b of selected.value) {
          assignBlock(b, id);
        }
    });
  }
  function remove() {
    if (!ids.value.length) return;
    edit(() => {
      if (tool.value === "seat") {
        patchSeats({ removed: true });
      } else
        area.value.blocks = area.value.blocks.filter(
          (b) => !chosen.value.has(b.id),
        );
      select([]);
    });
  }
  function duplicate(mirror = false) {
    if (!selected.value.length) return;
    const right = Math.max(
      ...shapes.value
        .filter((o) => chosen.value.has(o.b.id))
        .map(({ b, w, h, cy }) => {
          const angle = (b.rotation * Math.PI) / 180;
          return (
            b.x -
            cy * Math.sin(angle) +
            (Math.abs(w * Math.cos(angle)) + Math.abs(h * Math.sin(angle))) / 2
          );
        }),
    );

    edit(() => {
      const next = selected.value.map((b) => {
        const n = clone(b);
        n.id = uid();
        resetSeatIds(n);
        delete n.stadiumId;
        delete n.boundaryId;
        if (mirror) {
          n.x = 2 * (right + 16) - n.x;
          n.rotation = -b.rotation;
          n.mirrored = !b.mirrored;
        } else {
          n.x += 28;
          n.y += 28;
        }
        if (["rows", "table"].includes(b.kind))
          n.name = unique(b.name + " 副本", area.value.blocks);
        if (n.section)
          n.section = unique(
            n.section + " 副本",
            area.value.blocks.map((b) => ({ name: b.section || b.name })),
          );
        area.value.blocks.push(n);
        return n.id;
      });
      select(next);
    });
  }
  function make(kind: Kind, p: Point) {
    const defaults = {
      rows: {
        rows: layout.value === "linear" ? 3 : 7,
        cols: layout.value === "linear" ? 8 : 12,
        layout: layout.value,
        curve: layout.value === "arc" ? 24 : 0,
        fanAngle: 90,
      },
      table: { w: 56, h: 56 },
      stage: { w: 240, h: 64 },
      boundary: { w: 200, h: 100 },
      standing: { w: 170, h: 100 },
      text: { w: 120, h: 30, color: "#387265" },
    };
    return block(
      kind,
      unique(names[kind], area.value.blocks),
      p.x,
      p.y,
      band.value,
      defaults[kind],
    );
  }
  function safePlacement(blocks: Block[], upper: Block[][] = []) {
    if (!avoid.value) return true;
    const points = blocks.flatMap((b) => seats(b).map((s) => world(b, s)));
    const shift = clearPosition(points, obstacles(shapes.value));
    if (!shift) return false;
    if (shift.x || shift.y) {
      for (const b of [...blocks, ...upper.flat()]) {
        b.x += shift.x;
        b.y += shift.y;
      }
      notify("已自动避开相邻座位或物体");
    }
    return true;
  }
  function add(b: Block) {
    if (b.kind === "rows" && !b.boundaryId && !safePlacement([b]))
      return notify("周围空间不足，请更换位置");
    edit(() => {
      if (b.kind === "boundary") area.value.blocks.unshift(b);
      else area.value.blocks.push(b);
      if (!repeat.value) choose();
      select([b.id]);
    });
  }
  function switchLayout(l: Layout) {
    const b = current.value;
    if (tool.value === "rows") layout.value = l;
    if (b?.kind !== "rows") {
      return;
    }
    if (capacity({ ...b, layout: l }) > 15000)
      return notify("超过 15,000 座，请减小排数");
    edit(() => {
      if (l !== "ellipse") delete b.ellipse;
      b.layout = l;
      if (l === "fan") b.fanAngle ??= 90;
      else
        b.curve =
          l === "linear" ? 0 : b.curve || Math.min(100, Math.round(b.cols * 2));
    });
  }
  function createFanSection(options: FanSection) {
    const { rows, firstRowSeats, angle, x, y } = validateFanSection(options);
    const b = make("rows", { x, y });
    b.layout = "fan";
    b.fanAngle = angle;
    b.rows = rows;
    b.cols = firstRowSeats;
    if (capacity(b) > 15000)
      throw new VenueError("INVALID_ARGUMENT", "单组最多 15,000 座");

    add(b);
    return b.id;
  }
  function insertStands(blocks: Block[]) {
    edit(() => {
      area.value.blocks.push(...blocks);
      choose();
      select([blocks[blocks.length - 1].id]);
    });
  }
  function changeTier(key: "rows" | "rise", value: number) {
    const blocks = selected.value;
    if (
      !blocks[0]?.stadiumId ||
      !blocks.every((b) => b.stadiumId === blocks[0].stadiumId)
    )
      return;
    const { updates, error } = computeTierUpdates(blocks, key, value);
    if (error || !updates) return notify(error!);
    edit(() => blocks.forEach((b, i) => Object.assign(b, updates[i])));
  }
  function createStadium(options: StadiumOptions, center: Point) {
    const layers = stadiumLayers(
      options,
      plan.value.metersPerUnit,
      band.value,
      center,
      area.value.blocks,
    );
    if (!safePlacement(layers[0], layers.slice(1)))
      throw new VenueError("CONFLICT", "周围空间不足，请更换位置");
    edit(() => {
      const [base, ...upper] = layers;
      area.value.blocks.push(...base);
      upper.forEach((blocks, i) => {
        const name = i + 2 + " 层楼座";
        plan.value.areas.splice(index.value + 1 + i, 0, {
          id: uid(),
          name: plan.value.areas.some((a) => a.name === name)
            ? unique(name, plan.value.areas)
            : name,
          elevation: Number(
            (area.value.elevation + (i + 1) * options.height).toFixed(3),
          ),
          blocks,
        });
      });
      choose();
      select([base[base.length - 1].id]);
    });
  }
  function createRing(options: RingOptions, center: Point) {
    if (!Number.isFinite(center.x) || !Number.isFinite(center.y))
      throw new VenueError("INVALID_ARGUMENT", "圆心无效");
    const { b, rotations } = ringTemplate(options, band.value);
    const blocks = buildStands(b, center, rotations, area.value.blocks);
    if (!safePlacement(blocks))
      throw new VenueError("CONFLICT", "周围空间不足，请更换位置");
    insertStands(blocks);
  }
  function appendFan(direction: 1 | -1, spacing = 0) {
    const b = current.value;
    if (
      !b ||
      b.layout !== "fan" ||
      !Number.isFinite(spacing) ||
      spacing < 0 ||
      spacing > 180
    )
      throw new VenueError(
        "INVALID_ARGUMENT",
        "请选择扇形看台，间隔范围为 0° 至 180°",
      );
    insertStands(
      buildStands(
        b,
        fanCenter(b),
        [b.rotation + direction * ((b.fanAngle ?? 90) + spacing)],
        area.value.blocks,
      ),
    );
  }
  function nudge(x: number, y: number) {
    edit(() =>
      selected.value.forEach((b) => {
        b.x += x;
        b.y += y;
      }),
    );
  }
  function align(axis: "x" | "y", edge: "min" | "center" | "max" = "center") {
    const shifts = computeAlignShifts(shapes.value, chosen.value, axis, edge);
    if (!shifts.length) return;
    edit(() => {
      for (const { blocks, shift } of shifts)
        for (const b of blocks) b[axis] += shift;
    });
  }
  return {
    plan,
    freeRow,
    curveRow,
    seatMove,
    avoid,
    boundarySeats,
    repeat,
    layout,
    brush,
    snap,
    paint,
    brushCount,
    index,
    area,
    shapes,
    tool,
    ids,
    band,
    preview,
    toggleSeats: !!options.toggleSeats,
    state,
    on,
    select,
    exportPlan,
    markSaved,
    destroy: () => listeners.clear(),
    undo: () => history(),
    redo: () => history(true),
    chosen,
    selected,
    ringSelection,
    current,
    picks,
    expandSeats,
    activeBand,
    stats,
    dirty,
    past,
    future,
    snapshot,
    commit,
    edit,
    beginTransaction,
    get lastChange() {
      return lastChangeValue;
    },
    choose,
    history,
    open,

    switchArea,
    moveArea,
    newArea,
    dropArea,
    reorder,
    addBand,
    canDropBand,
    dropBand,
    patchSeats,
    applyBand,
    remove,
    duplicate,
    make,
    add,
    nudge,
    switchLayout,
    createFanSection,
    createRing,
    createStadium,
    changeTier,
    appendFan,
    align,
    notify,
  };
}
export type Editor = ReturnType<typeof createEditor>;
