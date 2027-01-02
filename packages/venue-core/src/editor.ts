import { lockedIds, linkedIds } from "@itagan/venue-placement/locks";
import { applyCommands, type EditorCommand } from "./commands";
import { createGeometryCache } from "./editor-geometry-cache";
import { diffPlanChanges, type EditorChangeSet } from "./changeset";
import { createEditorHistory } from "./editor-history";
import {
  assignBlock,
  collectBoundarySeats,
  computeSelectionRightEdge,
  expandSeatIds,
  paintShapes,
  patchPickedSeats,
  removeBandFromPlan,
} from "./editor-mutations";
import { computeAlignShifts, createStandActions } from "./stands";
import { clearPosition, obstacles, uniformRing } from "@itagan/venue-placement";
import {
  immutable,
  uid,
  resetSeatIds,
  seats,
  world,
  block,
  capacity,
  MAX_PARAMETRIC_SEATS,
  VenueError,
  checkPlanInputs,
  sameValue,
  type Layout,
  type Kind,
  type Plan,
  type ReadView,
  type VenueSpatialFeature,
  type Block,
  type PointXY,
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
  onListenerError?: (error: unknown) => void;
  toggleSeats?: boolean;
  state?: StateFactory;
  notify?: (message: string) => void;
  /** Sizing only, in drawing units. Identity and position are always assigned by make. */
  blockDefaults?: { rows?: { rows?: number; cols?: number } } & Partial<
    Record<Exclude<Kind, "rows">, { w?: number; h?: number }>
  >;
  /** Optional per-kind default name prefixes used by `make()` (defaults to neutral English names). */
  defaultBlockNames?: Partial<Record<Kind, string>>;
}
export type Tool =
  | "select"
  | "seat"
  | "brush"
  | "pan"
  | "rows"
  | "table"
  | "standing"
  | "stage"
  | "text"
  | "measure"
  | "boundary";
// Preserve the named type in emitted declarations across clean and warm builds.
type ToolCell = Cell<Tool>;
const DEFAULT_BLOCK_NAMES: Record<Kind, string> = {
  rows: "Rows",
  table: "Table",
  standing: "Standing",
  boundary: "Boundary",
  stage: "Stage",
  text: "Text",
};
export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}
export interface SavePointToken {
  readonly documentId: string;
  readonly snapshot: string;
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
    const set = listeners.get(event);
    if (!set) return;
    [...set].forEach((fn) => {
      if (!set.has(fn)) return;
      try {
        fn(change);
      } catch (error) {
        let diagnostic = error;
        if (options.onListenerError) {
          try {
            options.onListenerError(error);
            return;
          } catch (reportError) {
            diagnostic = { error, reportError };
          }
        }
        // eslint-disable-next-line no-console -- last resort when no host reporter succeeds
        console.error("[venue-core] " + event, diagnostic);
      }
    });
  }
  function notify(message: string) {
    options.notify?.(message);
  }
  function select(next: readonly string[]) {
    ids.value = Object.freeze(next.slice());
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
  function assertBand(id: string) {
    if (!plan.value.bands.some((b) => b.id === id))
      throw new VenueError("INVALID_ARGUMENT", "未知样式组 · " + id);
  }
  function paint(touched: Set<string>) {
    if (!touched.size) return;
    const id = band.value;
    assertBand(id);
    edit(() => paintShapes(shapes.value, touched, brush.value, id));
    brushCount.value = touched.size;
  }
  const initialPlan = clone(data);
  checkPlanInputs(initialPlan);
  const plan = ref(initialPlan);
  const index = ref(0),
    area = computed(() => plan.value.areas[index.value]);
  const tool: ToolCell = ref<Tool>("select"),
    ids = ref<readonly string[]>(Object.freeze([])),
    band = ref(plan.value.bands[1]?.id || plan.value.bands[0].id);
  const preview = ref(false);
  const shapeFor = createGeometryCache();
  const shapes = computed(() => {
    const blocks = area.value.blocks,
      locked = lockedIds(blocks);
    return blocks.map((b) => shapeFor(b, locked.has(b.id)));
  });
  // The selection is replaced atomically. Reuse the set even without computed caching.
  let lastIds: readonly string[] | undefined;
  let selection: ReadonlySet<string>;
  const deny = () => {
    throw new VenueError("INVALID_ARGUMENT", "请通过 select 修改选区");
  };
  const chosen = computed(() => {
    if (ids.value !== lastIds) {
      lastIds = ids.value;
      selection = Object.freeze(
        Object.assign(new Set(lastIds), {
          add: deny,
          delete: deny,
          clear: deny,
        }),
      );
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
    select(expandSeatIds(scope, picks.value, shapes.value));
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
        : a.blocks.map((b) => shapeFor(b))) {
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
  function choose(t: Tool = "select") {
    select([]);
    brushCount.value = 0;
    tool.value = t;
    emit("toolChange");
  }
  function pruneSelection() {
    if (ids.value.length) {
      const validIds =
        tool.value === "seat"
          ? new Set(shapes.value.flatMap((o) => o.list.map((s) => s.id)))
          : new Set(area.value.blocks.map((b) => b.id));
      const kept = ids.value.filter((id) => validIds.has(id));
      if (kept.length !== ids.value.length) select(kept);
    }
  }
  const historyController = createEditorHistory({
    plan,
    index,
    band,
    past,
    future,
    serializeState,
    notify,
    onChange(change) {
      lastChangeValue = change;
      if (change.source === "open") {
        choose();
        emit("areaChange");
      }
      if (change.source === "commit" || change.source === "cancel") {
        if (!area.value) index.value = 0;
        if (
          change.full ||
          change.kind === "structure" ||
          change.kind === "geometry" ||
          change.source === "cancel"
        )
          pruneSelection();
      }
      emit("change", change);
    },
    onAreaRestored(previousAreaId) {
      if (tool.value === "brush" || previousAreaId !== area.value.id) {
        choose(tool.value === "brush" ? "brush" : "select");
        if (previousAreaId !== area.value.id) emit("areaChange");
        return;
      }
      pruneSelection();
    },
  });
  const {
    snapshot,
    commit,
    editKnown: edit,
    edit: editHost,
    beginTransaction,
    history,
    reset: resetHistory,
  } = historyController;
  function execute(
    commands: readonly EditorCommand[],
    baseRevision:
      | number
      | Readonly<{
          documentId: string;
          revision: number;
        }> = historyController.base,
  ) {
    const initial = historyController.base;
    if (
      typeof baseRevision === "number"
        ? baseRevision !== initial.revision
        : baseRevision !== initial
    )
      throw new VenueError("CONFLICT", "编辑修订已变化");
    if (!commands.length) return;
    edit(() => {
      applyCommands(plan.value, commands);
      checkPlanInputs(plan.value);
    });
    return historyController.base !== initial ? lastChangeValue : undefined;
  }
  let saves = new WeakMap<SavePointToken, number>();
  let issued = 0,
    confirmed = 0;
  function open(p: Plan, fresh = false) {
    // Prepare and validate before invalidating the old history or active gesture.
    const nextPlan = clone(p);
    checkPlanInputs(nextPlan);
    const change = diffPlanChanges(plan.value, nextPlan, "open");
    const initial = fresh ? "" : JSON.stringify(nextPlan);
    resetHistory(change, () => {
      saves = new WeakMap();
      issued = confirmed = 0;
      plan.value = nextPlan;
      index.value = 0;
      band.value = nextPlan.bands[1]?.id || nextPlan.bands[0].id;
      saved.value = initial;
      preview.value = false;
    });
  }
  function captureSavePoint(): SavePointToken {
    historyController.assertSaveAllowed();
    const token = Object.freeze({
      documentId: plan.value.id,
      snapshot: serialized.value,
    });
    saves.set(token, ++issued);
    return token;
  }
  function markSaved(token?: SavePointToken): boolean {
    historyController.assertSaveAllowed(!!token);
    if (token) {
      const order = saves.get(token);
      if (
        order === undefined ||
        order <= confirmed ||
        token.documentId !== plan.value.id
      )
        return false;
      confirmed = order;
      saved.value = token.snapshot;
    } else {
      saved.value = serialized.value;
      confirmed = issued;
    }
    return !dirty.value;
  }
  function exportPlan() {
    return clone(plan.value);
  }
  function switchArea(i: number) {
    historyController.assertIdle(true);
    if (!plan.value.areas[i]) return;
    index.value = i;
    choose();
    emit("areaChange");
  }
  function moveArea(id: string) {
    const dest = plan.value.areas.findIndex((a) => a.id === id);
    if (dest < 0 || dest === index.value || !selected.value.length) return;
    const allow = editable();
    const initial = selected.value.filter(allow);
    if (!initial.length) return;
    const group = linkedIds(area.value.blocks, initial);
    const moving = area.value.blocks.filter((b) => group.has(b.id));
    edit(() => {
      area.value.blocks = area.value.blocks.filter((b) => !group.has(b.id));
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
        delete b.locked;
        b.id = ids.get(b.id)!;
        resetSeatIds(b);
        if (b.boundaryId) b.boundaryId = ids.get(b.boundaryId);
      }
      if (copy && plan.value.features)
        plan.value.features = plan.value.features.concat(
          plan.value.features
            .filter((f) => f.floorId === area.value.id)
            .map((f) => ({ ...clone(f), id: uid(), floorId: a.id })),
        );
      plan.value.areas.push(a);
      switchArea(plan.value.areas.length - 1);
    });
  }
  function dropArea() {
    if (plan.value.areas.length > 1)
      edit(() => {
        if (plan.value.features)
          plan.value.features = plan.value.features.filter(
            (f) => f.floorId !== area.value.id,
          );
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
      removeBandFromPlan(plan.value, id, band.value);
    });
  }
  function boundarySeats(b: Block) {
    return collectBoundarySeats(b, shapes.value);
  }
  function patchSeats(change: Override) {
    historyController.patch(() => patchPickedSeats(picks.value, change));
  }
  function applyBand(id: string) {
    assertBand(id);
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
  function getBlock(blockId: string): ReadView<Block> | undefined {
    for (const a of plan.value.areas) {
      const found = a.blocks.find((b) => b.id === blockId);
      if (found) return immutable(clone(found));
    }
    return undefined;
  }
  function isLocked(blockId: string): boolean {
    for (const a of plan.value.areas) {
      if (a.blocks.some((b) => b.id === blockId))
        return lockedIds(a.blocks).has(blockId);
    }
    return false;
  }
  function editable() {
    const locked = lockedIds(area.value.blocks);
    const hasLocked =
      tool.value === "seat"
        ? picks.value.some(({ b }) => locked.has(b.id))
        : ids.value.some((id) => locked.has(id));
    if (hasLocked) notify("已跳过锁定对象");
    return (b: Block) => !locked.has(b.id);
  }
  function remove() {
    if (!ids.value.length) return;
    edit(() => {
      const allow = editable();
      if (tool.value === "seat") {
        patchPickedSeats(
          picks.value.filter(({ b }) => allow(b)),
          { removed: true },
        );
      } else {
        area.value.blocks = area.value.blocks.filter(
          (b) => !chosen.value.has(b.id) || !allow(b),
        );
      }
      select([]);
    });
  }
  function duplicate(mirror = false) {
    if (!selected.value.length) return;
    const right = computeSelectionRightEdge(shapes.value, chosen.value);

    edit(() => {
      const next = selected.value.map((b) => {
        const n = clone(b);
        n.id = uid();
        resetSeatIds(n);
        delete n.locked;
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
  const blockNames = { ...DEFAULT_BLOCK_NAMES };
  const sizing = options.blockDefaults && { ...options.blockDefaults };
  for (const kind of Object.keys(blockNames) as Kind[]) {
    const name = options.defaultBlockNames?.[kind];
    if (typeof name === "string" && name.trim()) blockNames[kind] = name.trim();
    if (sizing) sizing[kind] = { ...sizing[kind] };
  }
  function make(kind: Kind, p: PointXY) {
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
    const b = block(
      kind,
      unique(blockNames[kind], area.value.blocks),
      p.x,
      p.y,
      band.value,
      defaults[kind],
    );
    if (sizing) {
      if (kind === "rows") {
        b.rows = sizing.rows?.rows ?? b.rows;
        b.cols = sizing.rows?.cols ?? b.cols;
        if (
          ![b.rows, b.cols].every((n) => Number.isSafeInteger(n) && n > 0) ||
          b.rows * b.cols > MAX_PARAMETRIC_SEATS ||
          capacity(b) > MAX_PARAMETRIC_SEATS
        )
          throw new VenueError("INVALID_ARGUMENT", "默认行列数无效");
      } else {
        b.w = sizing[kind]?.w ?? b.w;
        b.h = sizing[kind]?.h ?? b.h;
        if (![b.w, b.h].every((n) => Number.isFinite(n) && n > 0))
          throw new VenueError("INVALID_ARGUMENT", "默认尺寸无效");
      }
    }
    return b;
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
  function add(input: Block) {
    historyController.assertIdle();
    const b = clone(input);
    // Host input may contain duplicate IDs or excessive slots. Validate before
    // avoid expands seats and before selection/tool listeners see the change.
    checkPlanInputs({
      ...plan.value,
      areas: plan.value.areas.map((a, i) =>
        i === index.value ? { ...a, blocks: [...a.blocks, b] } : a,
      ),
    });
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
    if (capacity({ ...b, layout: l }) > MAX_PARAMETRIC_SEATS)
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
  const { createFanSection, changeTier, createStadium, createRing, appendFan } =
    createStandActions({
      getPlan: () => plan.value,
      getArea: () => area.value,
      getAreaIndex: () => index.value,
      getBand: () => band.value,
      getSelected: () => selected.value,
      getCurrent: () => current.value,
      make,
      add,
      edit,
      choose,
      select,
      notify,
      safePlacement,
      unique,
    });
  function nudge(x: number, y: number) {
    edit(() =>
      selected.value.filter(editable()).forEach((b) => {
        b.x += x;
        b.y += y;
      }),
    );
  }
  function align(axis: "x" | "y", edge: "min" | "center" | "max" = "center") {
    const allow = editable();
    const shifts = computeAlignShifts(
      shapes.value.filter((o) => allow(o.b)),
      chosen.value,
      axis,
      edge,
    );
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
    ids: computed(() => ids.value),
    band,
    preview,
    toggleSeats: !!options.toggleSeats,
    state,
    on,
    select,
    getBlock,
    isLocked,
    selectAll() {
      select(
        tool.value === "seat"
          ? shapes.value.flatMap((o) => o.list.map((s) => s.id))
          : area.value.blocks.filter(editable()).map((b) => b.id),
      );
    },
    exportPlan,
    captureSavePoint,
    markSaved,
    destroy() {
      saves = new WeakMap();
      listeners.clear();
    },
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
    past: computed(() => Object.freeze(past.value.slice())),
    future: computed(() => Object.freeze(future.value.slice())),
    snapshot,
    commit,
    edit: editHost,
    setFeature(id: string, value: Omit<VenueSpatialFeature, "id"> | null) {
      editHost(() => {
        const list = plan.value.features ?? [];
        const i = list.findIndex((f) => f.id === id);
        const next = value === null ? null : { ...clone(value), id };
        // Unlock is an isolated history operation. Reject a simultaneous
        // change of geometry, style, ownership or any other saved field.
        if (
          list[i]?.locked &&
          (next?.locked !== false ||
            !sameValue({ ...list[i], locked: false }, next))
        )
          throw new VenueError("CONFLICT", "空间要素已锁定");
        if (next === null) {
          if (i >= 0) list.splice(i, 1);
          return;
        }
        list[i < 0 ? list.length : i] = next;
        plan.value.features = list;
      });
    },
    execute,
    /** Retain this exact object for deferred execute calls, including across same-ID reopen. */
    get editBase() {
      return historyController.base;
    },
    get geometryRevision() {
      return historyController.revision;
    },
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
