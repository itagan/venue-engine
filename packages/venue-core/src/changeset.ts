import { seatId, type Block, type Plan } from "@itagan/venue-model";

export type EditorChangeKind =
  "pose" | "style" | "geometry" | "structure" | "area" | "meta" | "reset";

export type EditorChangeSource =
  "commit" | "preview" | "cancel" | "undo" | "redo" | "open";

export interface EditorChangeSet {
  readonly documentId: string;
  readonly baseRevision: number;
  readonly revision: number;
  readonly domains: readonly EditorChangeKind[];
  readonly full: boolean;
  /** Explicitly changed overrides. For topology and pose changes, invalidate whole blockIds. */
  readonly seatIds: readonly string[];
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

/**
 * A host edit can mutate nested values in place. Replace changed container
 * references so both reactive hosts and the reference-based shape cache
 * observe the edit, without replacing the host's block instance.
 */
export function refreshGeometryInputs(
  before: Plan,
  after: Plan,
  reverted?: ReadonlySet<string>,
) {
  const previous = new Map(
    before.areas.flatMap((a) => a.blocks.map((b) => [b.id, b] as const)),
  );
  for (const area of after.areas) {
    for (const block of area.blocks) {
      const old = previous.get(block.id);
      if (!old) continue;
      for (const key of [
        "overrides",
        "seatIds",
        "rowBands",
        "polygon",
        "path",
      ] as const) {
        const value = block[key];
        if (value && (reverted?.has(block.id) || !deepEqual(old[key], value))) {
          Object.assign(block, {
            [key]: Array.isArray(value) ? value.slice() : { ...value },
          });
        }
      }
    }
  }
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
  domains: Set<EditorChangeKind>,
  seatIds: Set<string>,
) {
  if (prev === next) return false;
  let changed = false;
  const rp = prev as unknown as Record<string, unknown>;
  const rn = next as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(rp), ...Object.keys(rn)]);
  for (const k of keys) {
    if (k === "overrides") {
      const ov = classifyOverridesChange(prev.overrides, next.overrides);
      if (ov !== "none") {
        changed = true;
        domains.add(ov);
        for (const key of new Set([
          ...Object.keys(prev.overrides),
          ...Object.keys(next.overrides),
        ])) {
          const from = prev.overrides[key],
            to = next.overrides[key];
          if (!deepEqual(from, to)) seatIds.add(seatId(next, key));
          if (from?.band !== to?.band) domains.add("style");
        }
      }
      continue;
    }
    if (deepEqual(rp[k], rn[k])) continue;
    changed = true;
    domains.add(
      POSE_KEYS.has(k) ? "pose" : STYLE_KEYS.has(k) ? "style" : "geometry",
    );
  }
  return changed;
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
  baseRevision = 0,
): EditorChangeSet {
  const revision =
    baseRevision +
    Number(source === "commit" || source === "undo" || source === "redo");
  const common = { documentId: after.id, baseRevision, revision };
  const domains = new Set<EditorChangeKind>();
  const seatIds = new Set<string>();
  if (source === "open") {
    return Object.freeze({
      ...common,
      full: true,
      seatIds: Object.freeze([]),
      domains: Object.freeze(["reset"] as const),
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
  if (!deepEqual(before.bands, after.bands)) domains.add("style");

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
      if (classifyBlockChange(pb, nb, domains, seatIds)) {
        areaIds.add(nextArea.id);
        blockIds.add(nb.id);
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

  if (areaChanged) domains.add("area");
  if (structureChanged) domains.add("structure");
  if (
    !domains.size ||
    before.name !== after.name ||
    before.metersPerUnit !== after.metersPerUnit
  )
    domains.add("meta");
  let kind: EditorChangeKind = "meta";
  if (areaChanged) kind = "area";
  else if (structureChanged) kind = "structure";
  else if (domains.has("geometry")) kind = "geometry";
  else if (domains.has("pose")) kind = "pose";
  else if (domains.has("style")) kind = "style";

  return Object.freeze({
    ...common,
    domains: Object.freeze([...domains]),
    seatIds: Object.freeze([...seatIds]),
    full:
      areaChanged ||
      before.id !== after.id ||
      before.metersPerUnit !== after.metersPerUnit,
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
