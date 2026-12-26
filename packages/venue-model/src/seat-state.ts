import { deliverChanges } from "./visual-snapshot";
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

function toEntries(
  input: ReadonlyMap<string, SeatVisualState> | Record<string, SeatVisualState>,
): Iterable<[string, SeatVisualState]> {
  return input instanceof Map ? input.entries() : Object.entries(input);
}

/**
 * 计算两份不可变状态 Map 之间的差量变更，直接用于 `viewer.patchSeatStates`。
 * 若两份引用相同，立即返回空数组。
 */
export function diffSeatStates(
  prev: ReadonlyMap<string, SeatVisualState>,
  next: ReadonlyMap<string, SeatVisualState>,
): Array<[string, SeatVisualState | null]> {
  if (prev === next) return [];
  const changes: Array<[string, SeatVisualState | null]> = [];
  for (const [id, state] of next) {
    if (!sameVisualState(prev.get(id), state)) {
      changes.push([id, state]);
    }
  }
  for (const id of prev.keys()) {
    if (!next.has(id)) {
      changes.push([id, null]);
    }
  }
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

function copyOverlay(value: SeatOverlay): SeatOverlay {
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

/**
 * Stateful `SeatOverlay` snapshot synchronizer for 2D viewers exposing `patchSeatOverlays`.
 * Skips unchanged entries and emits null patches for removed seat IDs.
 */
export function createSeatOverlaySync(target: {
  patchSeatOverlays(
    changes: Iterable<readonly [string, SeatOverlay | null]>,
  ): void;
}) {
  const applied = new Map<string, SeatOverlay>();
  return {
    get size() {
      return applied.size;
    },
    /** Acknowledge a sparse patch only after delivery. Keep full snapshot diff coherent. */
    patch(input: Iterable<readonly [string, SeatOverlay | null]>): boolean {
      const changes = new Map(input);
      if (!changes.size) return false;
      deliverChanges(applied, changes, copyOverlay, () =>
        target.patchSeatOverlays(changes),
      );
      return true;
    },
    update(next: ReadonlyMap<string, SeatOverlay>): boolean {
      const changes = new Map<string, SeatOverlay | null>();
      for (const [id, value] of next) {
        const old = applied.get(id);
        if (
          !old ||
          old.label !== value.label ||
          old.labelColor !== value.labelColor ||
          old.ringColor !== value.ringColor ||
          old.badgeColor !== value.badgeColor ||
          !sameOverlayIcon(old.icon, value.icon)
        ) {
          changes.set(id, value);
        }
      }
      for (const id of applied.keys()) {
        if (!next.has(id)) changes.set(id, null);
      }
      if (!changes.size) return false;
      deliverChanges(applied, changes, copyOverlay, () =>
        target.patchSeatOverlays(changes),
      );
      return true;
    },
    clear() {
      if (!applied.size) return;
      const removals = new Map<string, null>();
      for (const id of applied.keys()) removals.set(id, null);
      target.patchSeatOverlays(removals);
      applied.clear();
    },
    reset() {
      applied.clear();
    },
  };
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
  let applied: Map<string, SeatVisualState> | undefined;
  return {
    get size() {
      return applied?.size ?? 0;
    },
    /** Acknowledge a sparse patch only after delivery. Keep full snapshot diff coherent. */
    patch(input: Iterable<readonly [string, SeatVisualState | null]>): boolean {
      const changes = new Map(input);
      if (!changes.size) return false;
      const current = applied ?? new Map<string, SeatVisualState>();
      deliverChanges(current, changes, cloneState, () =>
        target.patchSeatStates(changes),
      );
      applied = current;
      return true;
    },
    update(next: ReadonlyMap<string, SeatVisualState>): boolean {
      if (!applied) {
        const pending = new Map<string, SeatVisualState>();
        for (const [id, value] of next) pending.set(id, cloneState(value));
        if (target.setSeatStates) {
          target.setSeatStates(next);
        } else if (next.size) {
          target.patchSeatStates(next);
        }
        // Only acknowledge a snapshot once the target has accepted it.
        applied = pending;
        return next.size > 0;
      }
      const changes = diffSeatStates(applied, next);
      if (!changes.length) return false;
      deliverChanges(applied, changes, cloneState, () =>
        target.patchSeatStates(changes),
      );
      return true;
    },
    clear() {
      if (!applied?.size) {
        applied = undefined;
        return;
      }
      const removals: Array<[string, null]> = [];
      for (const id of applied.keys()) removals.push([id, null]);
      target.patchSeatStates(removals);
      applied.clear();
    },
    reset() {
      applied = undefined;
    },
  };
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

  if (initial) {
    for (const [id, state] of toEntries(initial)) {
      map.set(id, cloneState(state));
    }
    if (map.size > 0) version = 1;
  }

  return {
    get version() {
      return version;
    },
    get(id: string) {
      return map.get(id);
    },
    set(next) {
      const dirty = new Set<string>();
      const seen = new Set<string>();
      for (const [id, state] of toEntries(next)) {
        seen.add(id);
        const prev = map.get(id);
        if (!sameVisualState(prev, state)) {
          map.set(id, cloneState(state));
          dirty.add(id);
        }
      }
      for (const id of [...map.keys()]) {
        if (!seen.has(id)) {
          map.delete(id);
          dirty.add(id);
        }
      }
      if (dirty.size > 0) version++;
      return dirty;
    },
    patch(changes) {
      const dirty = new Set<string>();
      for (const [id, next] of new Map(changes)) {
        const prev = map.get(id);
        if (next === null) {
          if (prev !== undefined) {
            map.delete(id);
            dirty.add(id);
          }
        } else if (!sameVisualState(prev, next)) {
          map.set(id, cloneState(next));
          dirty.add(id);
        }
      }
      if (dirty.size > 0) version++;
      return dirty;
    },
    clear() {
      const dirty = new Set<string>(map.keys());
      if (dirty.size > 0) {
        map.clear();
        version++;
      }
      return dirty;
    },
    entries() {
      return map.entries();
    },
  };
}
