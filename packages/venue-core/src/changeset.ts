import type { Block, Plan } from "@itagan/venue-model";

export type EditorChangeKind =
  "pose" | "style" | "geometry" | "structure" | "area" | "meta" | "reset";

export type EditorChangeSource =
  "commit" | "preview" | "cancel" | "undo" | "redo" | "open";

export interface EditorChangeSet {
  readonly kind: EditorChangeKind;
  readonly source: EditorChangeSource;
  readonly areaIds: readonly string[];
  readonly blockIds: readonly string[];
  readonly label?: string;
}

export interface EditorTransaction {
  readonly active: boolean;
  readonly label?: string;
  preview(fn: () => void): void;
  commit(): EditorChangeSet | undefined;
  cancel(): void;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== "object" ||
    typeof b !== "object" ||
    a === null ||
    b === null
  ) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
      return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  const keysA = Object.keys(ra);
  const keysB = Object.keys(rb);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (!Object.prototype.hasOwnProperty.call(rb, k)) return false;
    if (!deepEqual(ra[k], rb[k])) return false;
  }
  return true;
}

const POSE_KEYS = new Set(["x", "y", "z", "rotation"]);
const STYLE_KEYS = new Set(["band", "color", "rowBands"]);

function classifyOverridesChange(
  a: Block["overrides"],
  b: Block["overrides"],
): "none" | "style" | "geometry" {
  if (a === b) return "none";
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let changed = false;
  for (const k of keys) {
    const oa = a[k];
    const ob = b[k];
    if (oa === ob) continue;
    if (!oa || !ob) {
      const only = oa ?? ob;
      const nonBand = Object.keys(only).some(
        (f) =>
          f !== "band" && (only as Record<string, unknown>)[f] !== undefined,
      );
      if (nonBand) return "geometry";
      if (only.band !== undefined) changed = true;
      continue;
    }
    const fields = new Set([...Object.keys(oa), ...Object.keys(ob)]);
    for (const f of fields) {
      const va = (oa as Record<string, unknown>)[f];
      const vb = (ob as Record<string, unknown>)[f];
      if (deepEqual(va, vb)) continue;
      if (f !== "band") return "geometry";
      changed = true;
    }
  }
  return changed ? "style" : "none";
}

function classifyBlockChange(
  prev: Block,
  next: Block,
): "none" | "pose" | "style" | "geometry" {
  if (prev === next) return "none";
  let pose = false;
  let style = false;
  const rp = prev as unknown as Record<string, unknown>;
  const rn = next as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(rp), ...Object.keys(rn)]);
  for (const k of keys) {
    if (k === "overrides") {
      const ov = classifyOverridesChange(prev.overrides, next.overrides);
      if (ov === "geometry") return "geometry";
      if (ov === "style") style = true;
      continue;
    }
    if (deepEqual(rp[k], rn[k])) continue;
    if (POSE_KEYS.has(k)) {
      pose = true;
    } else if (STYLE_KEYS.has(k)) {
      style = true;
    } else {
      return "geometry";
    }
  }
  if (pose) return "pose";
  if (style) return "style";
  return "none";
}

/**
 * Compute a frozen, business-agnostic `EditorChangeSet` describing what changed
 * between two `Plan` states.
 */
export function diffPlanChanges(
  before: Readonly<Plan>,
  after: Readonly<Plan>,
  source: EditorChangeSource,
  label?: string,
): EditorChangeSet {
  if (source === "open") {
    return Object.freeze({
      kind: "reset" as const,
      source,
      areaIds: Object.freeze(after.areas.map((a) => a.id)),
      blockIds: Object.freeze([]),
      ...(label !== undefined ? { label } : {}),
    });
  }

  const areaIds = new Set<string>();
  const blockIds = new Set<string>();
  let areaChanged = before.areas.length !== after.areas.length;
  let structureChanged = false;
  let geometryChanged = false;
  let poseChanged = false;
  let styleChanged = !deepEqual(before.bands, after.bands);

  const beforeAreas = new Map(before.areas.map((a) => [a.id, a]));
  const afterAreas = new Map(after.areas.map((a) => [a.id, a]));

  for (let i = 0; i < after.areas.length; i++) {
    const nextArea = after.areas[i];
    const prevArea = beforeAreas.get(nextArea.id);
    if (!prevArea) {
      areaChanged = true;
      areaIds.add(nextArea.id);
      for (const b of nextArea.blocks) blockIds.add(b.id);
      continue;
    }
    if (
      before.areas[i]?.id !== nextArea.id ||
      prevArea.name !== nextArea.name ||
      prevArea.elevation !== nextArea.elevation
    ) {
      areaChanged = true;
      areaIds.add(nextArea.id);
    }

    const prevBlocks = new Map(prevArea.blocks.map((b) => [b.id, b]));
    const nextBlocks = new Map(nextArea.blocks.map((b) => [b.id, b]));

    if (prevArea.blocks.length !== nextArea.blocks.length) {
      structureChanged = true;
      areaIds.add(nextArea.id);
    }
    for (const pb of prevArea.blocks) {
      if (!nextBlocks.has(pb.id)) {
        structureChanged = true;
        areaIds.add(nextArea.id);
        blockIds.add(pb.id);
      }
    }
    for (let j = 0; j < nextArea.blocks.length; j++) {
      const nb = nextArea.blocks[j];
      const pb = prevBlocks.get(nb.id);
      if (!pb) {
        structureChanged = true;
        areaIds.add(nextArea.id);
        blockIds.add(nb.id);
        continue;
      }
      if (prevArea.blocks[j]?.id !== nb.id) {
        structureChanged = true;
        areaIds.add(nextArea.id);
        blockIds.add(nb.id);
      }
      const cls = classifyBlockChange(pb, nb);
      if (cls !== "none") {
        areaIds.add(nextArea.id);
        blockIds.add(nb.id);
        if (cls === "geometry") geometryChanged = true;
        else if (cls === "pose") poseChanged = true;
        else if (cls === "style") styleChanged = true;
      }
    }
  }

  for (const prevArea of before.areas) {
    if (!afterAreas.has(prevArea.id)) {
      areaChanged = true;
      areaIds.add(prevArea.id);
      for (const b of prevArea.blocks) blockIds.add(b.id);
    }
  }

  let kind: EditorChangeKind = "meta";
  if (areaChanged) kind = "area";
  else if (structureChanged) kind = "structure";
  else if (geometryChanged) kind = "geometry";
  else if (poseChanged) kind = "pose";
  else if (styleChanged) kind = "style";

  return Object.freeze({
    kind,
    source,
    areaIds: Object.freeze([...areaIds]),
    blockIds: Object.freeze([...blockIds]),
    ...(label !== undefined ? { label } : {}),
  });
}

/**
 * Reconcile a newly restored `Plan` against `current` by reusing existing `Block`
 * object references for blocks whose content is deeply equal, preserving
 * WeakMap geometry caches and renderer layer caches across undo/redo/cancel.
 */
export function reconcilePlanBlocks(
  current: Readonly<Plan>,
  restored: Plan,
): Plan {
  const currentAreas = new Map(current.areas.map((a) => [a.id, a]));
  for (const area of restored.areas) {
    const prevArea = currentAreas.get(area.id);
    if (!prevArea) continue;
    const prevBlocks = new Map(prevArea.blocks.map((b) => [b.id, b]));
    for (let i = 0; i < area.blocks.length; i++) {
      const nextBlock = area.blocks[i];
      const prevBlock = prevBlocks.get(nextBlock.id);
      if (prevBlock && deepEqual(prevBlock, nextBlock)) {
        area.blocks[i] = prevBlock;
      }
    }
  }
  return restored;
}
