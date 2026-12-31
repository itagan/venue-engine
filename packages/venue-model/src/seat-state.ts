import { createVisualChannel, diffValues, visitDiff } from "./visual-snapshot";
export interface SeatVisualState {
  /** 颜色 key（对应 palette 中的 id）或直接 hex 色值 */
  colorKey?: string;
  /** 可选直接覆盖颜色（优先于 colorKey） */
  color?: string;
  /** 可选透明度 0..1 */
  alpha?: number;
  /** 业务自定义状态位标记（如 选中/禁用/已售/无障碍） */
  flags?: number;
}

export interface SeatStateStore {
  readonly version: number;
  get(id: string): Readonly<SeatVisualState> | undefined;
  /** 全量替换，返回实际发生视觉变化的脏 ID 集合 */
  set(
    next:
      ReadonlyMap<string, SeatVisualState> | Record<string, SeatVisualState>,
  ): Set<string>;
  /** 增量合并/删除（值为 null 表示清除），返回脏 ID 集合 */
  patch(
    changes: Iterable<readonly [string, SeatVisualState | null]>,
  ): Set<string>;
  /** 清空全部状态，返回被清除的 ID 集合 */
  clear(): Set<string>;
  entries(): IterableIterator<[string, Readonly<SeatVisualState>]>;
}

function sameVisualState(
  a: SeatVisualState | undefined,
  b: SeatVisualState | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.colorKey === b.colorKey &&
    a.color === b.color &&
    a.alpha === b.alpha &&
    a.flags === b.flags
  );
}

function cloneState(s: SeatVisualState): Readonly<SeatVisualState> {
  return Object.freeze({
    colorKey: s.colorKey,
    color: s.color,
    alpha: s.alpha,
    flags: s.flags,
  });
}

/** Convert color-key snapshots to complete seat patches, using the current
 * visual state for changed IDs only. A removed key clears just colorKey. */
export function diffSeatStates(
  prev: ReadonlyMap<string, string>,
  next: ReadonlyMap<string, string>,
  options: { getState(id: string): Readonly<SeatVisualState> | undefined },
): Array<[string, SeatVisualState | null]>;
/**
 * 计算两份不可变状态 Map 之间的差量变更，直接用于 `viewer.patchSeatStates`。
 * 若两份引用相同，立即返回空数组。
 */
export function diffSeatStates(
  prev: ReadonlyMap<string, SeatVisualState>,
  next: ReadonlyMap<string, SeatVisualState>,
): Array<[string, SeatVisualState | null]>;
export function diffSeatStates(
  prev: ReadonlyMap<string, SeatVisualState> | ReadonlyMap<string, string>,
  next: ReadonlyMap<string, SeatVisualState> | ReadonlyMap<string, string>,
  options?: { getState(id: string): Readonly<SeatVisualState> | undefined },
): Array<[string, SeatVisualState | null]> {
  if (!options)
    return diffValues(
      prev as ReadonlyMap<string, SeatVisualState>,
      next as ReadonlyMap<string, SeatVisualState>,
      sameVisualState,
    );
  const changes: Array<[string, SeatVisualState | null]> = [];
  visitDiff(
    prev as ReadonlyMap<string, string>,
    next as ReadonlyMap<string, string>,
    (a, b) => a === b,
    (id, key) => {
      const state = options.getState(id);
      if (state?.colorKey === (key ?? undefined)) return;
      const { color, alpha, flags } = state ?? {};
      changes.push([
        id,
        key !== null ||
        color !== undefined ||
        alpha !== undefined ||
        flags !== undefined
          ? { colorKey: key ?? undefined, color, alpha, flags }
          : null,
      ]);
    },
  );
  return changes;
}

export interface SeatOverlayIcon {
  /** 图片或图标 URL（支持 HTTP/HTTPS/DataURL/BlobURL） */
  url: string;
  /** 图标直径/边长（世界像素基准，默认 12） */
  size?: number;
  /** 裁剪形态："circle" | "square"，默认 "circle" */
  shape?: "circle" | "square";
  /** 相对座位中心的偏移，默认 { x: 0, y: 0 } */
  offset?: { x: number; y: number };
}

export interface SeatOverlay {
  /** 短标签文本（放大后显示） */
  label?: string;
  /** 标签文字颜色，默认 #17314d */
  labelColor?: string;
  /** 外圈高亮描边颜色 */
  ringColor?: string;
  /** 右上角角标圆点颜色 */
  badgeColor?: string;
  /** 跨后端（WebGL / WebGPU / Canvas2D）座位头像/联名图标 */
  icon?: SeatOverlayIcon;
}

export function copyOverlay(value: SeatOverlay): SeatOverlay {
  const { icon } = value;
  return {
    ...value,
    icon: icon && { ...icon, offset: icon.offset && { ...icon.offset } },
  };
}

function sameOverlayIcon(
  a: SeatOverlayIcon | undefined,
  b: SeatOverlayIcon | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.url === b.url &&
    a.size === b.size &&
    a.shape === b.shape &&
    a.offset?.x === b.offset?.x &&
    a.offset?.y === b.offset?.y
  );
}

export function sameOverlay(old: SeatOverlay | undefined, value: SeatOverlay) {
  return (
    !!old &&
    old.label === value.label &&
    old.labelColor === value.labelColor &&
    old.ringColor === value.ringColor &&
    old.badgeColor === value.badgeColor &&
    sameOverlayIcon(old.icon, value.icon)
  );
}

/**
 * Stateful `SeatOverlay` snapshot synchronizer for 2D viewers exposing `patchSeatOverlays`.
 * Skips unchanged entries and emits null patches for removed seat IDs.
 */
export function createSeatOverlaySync(target: {
  patchSeatOverlays(
    changes: Iterable<readonly [string, SeatOverlay | null]>,
  ): void;
}) {
  return createSeatOverlayChannel(target);
}

export function createSeatOverlayChannel(
  target: Parameters<typeof createSeatOverlaySync>[0],
  accept?: (id: string, value: SeatOverlay) => boolean,
) {
  return createVisualChannel<SeatOverlay>(
    copyOverlay,
    sameOverlay,
    (changes) => {
      // Detach nested icons without allocating an intermediate array of pairs.
      const batch = new Map<string, SeatOverlay | null>();
      changes.forEach((value, id) =>
        batch.set(id, value && copyOverlay(value)),
      );
      target.patchSeatOverlays(batch);
    },
    undefined,
    accept,
    (id, value) =>
      target.patchSeatOverlays(
        new Map<string, SeatOverlay | null>().set(
          id,
          value && copyOverlay(value),
        ),
      ),
  );
}

/**
 * Stateful `SeatVisualState` snapshot synchronizer for 2D viewers and 3D mounts.
 * Uses `setSeatStates` on the first snapshot (when provided) and incremental
 * `patchSeatStates` diffs thereafter. No-op snapshots return `false`.
 */
export function createSeatStateSync(target: {
  setSeatStates?(states: ReadonlyMap<string, SeatVisualState>): void;
  patchSeatStates(
    changes: Iterable<readonly [string, SeatVisualState | null]>,
  ): void;
}) {
  return createSeatStateChannel(target);
}

export function createSeatStateChannel(
  target: Parameters<typeof createSeatStateSync>[0],
  accept?: (id: string, value: SeatVisualState) => boolean,
) {
  return createVisualChannel<SeatVisualState>(
    cloneState,
    sameVisualState,
    // State records are frozen. Only the collection needs isolation.
    (changes) => target.patchSeatStates(new Map(changes)),
    target.setSeatStates?.bind(target),
    accept,
    (id, state) =>
      target.patchSeatStates(
        new Map<string, SeatVisualState | null>().set(id, state),
      ),
  );
}

/**
 * 纯 JS 增量座位视觉状态存储，与几何 `VenueDocument` 完全解耦。
 * 每次 `set` / `patch` / `clear` 仅返回发生实际变化的脏 ID 集合，供渲染层按块局部重绘。
 */
export function createSeatStateStore(
  initial?:
    ReadonlyMap<string, SeatVisualState> | Record<string, SeatVisualState>,
): SeatStateStore {
  const map = new Map<string, Readonly<SeatVisualState>>();
  let version = 0;

  function apply(
    changes:
      | ReadonlyMap<string, SeatVisualState | null>
      | (readonly [string, SeatVisualState | null])[],
    full = false,
  ) {
    const dirty = new Set<string>();
    function write(next: SeatVisualState | null, id: string) {
      if (next === null) {
        if (map.delete(id)) dirty.add(id);
      } else if (!sameVisualState(map.get(id), next)) {
        map.set(id, cloneState(next));
        dirty.add(id);
      }
    }
    // Avoid allocating an entry tuple for every seat in native Maps.
    if (
      changes instanceof Map &&
      changes[Symbol.iterator] === Map.prototype.entries
    )
      Map.prototype.forEach.call(changes, write);
    else if (Array.isArray(changes) && changes.length === 1) {
      const pair = changes[0];
      write(pair[1], pair[0]);
    } else for (const [id, next] of changes) write(next, id);

    // Every incoming key is now present. A larger store is the only case
    // that needs a removal pass. Records already have unique own keys.
    const record = Array.isArray(changes);
    if (full && map.size > (record ? changes.length : changes.size)) {
      const keep = record ? new Map(changes) : changes;
      for (const id of map.keys())
        if (!keep.has(id)) {
          map.delete(id);
          dirty.add(id);
        }
    }
    if (dirty.size) version++;
    return dirty;
  }
  const store: SeatStateStore = {
    get version() {
      return version;
    },
    get(id) {
      return map.get(id);
    },
    set(next) {
      return apply(Symbol.iterator in next ? next : Object.entries(next), true);
    },
    patch(changes) {
      // A single native array entry has no duplicate IDs to coalesce.
      if (
        Array.isArray(changes) &&
        changes.length === 1 &&
        changes[Symbol.iterator] === Array.prototype.values
      )
        return apply(changes);
      // Native maps already represent the last write per ID. Materialize
      // custom iterables before mutating the store, including proxy iterators.
      return apply(
        changes instanceof Map &&
          changes[Symbol.iterator] === Map.prototype.entries
          ? changes
          : new Map(changes),
      );
    },
    clear() {
      const dirty = new Set(map.keys());
      if (dirty.size) {
        map.clear();
        version++;
      }
      return dirty;
    },
    entries() {
      return map.entries();
    },
  };
  if (initial) store.set(initial);
  return store;
}
