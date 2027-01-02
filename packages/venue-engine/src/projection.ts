import type { VenueDocumentView } from "@itagan/venue-model";
import { clone, type Editor, type EditorChangeSet } from "@itagan/venue-core";
import {
  DOCUMENT_SLOT_LIMIT,
  VenueError,
  sameValue,
  toVenueDocument,
  seatId,
  rowCount,
  type Block,
  type Plan,
  type VenueDocument,
} from "@itagan/venue-model";

type Area = Plan["areas"][number];
interface Segment {
  area: Area;
  index: number;
  ids: string[];
  count: number;
}

function snapshot<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch (error) {
    if ((error as Error)?.name !== "DataCloneError") throw error;
    throw new VenueError(
      "INVALID_ARGUMENT",
      "投影需要可克隆数据，请先解包 Proxy",
    );
  }
}

// The public document can be passed to existing readers, but is immutable at runtime.
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// Run only after the model has checked slot counts, including hidden slots.
function slots(block: Block) {
  const ids: string[] = [];
  if (block.kind === "rows" || block.kind === "table") {
    for (let r = 0; r < (block.kind === "table" ? 1 : block.rows); r++)
      for (let c = 0, n = rowCount(block, r); c < n; c++)
        ids.push(seatId(block, r + "-" + c));
  }
  return ids;
}

function build(plan: Plan) {
  const doc = freeze(toVenueDocument(plan));
  const segments = new Map<string, Segment>();
  const owners = new Map<string, string>();
  let offset = 0;
  for (const area of plan.areas)
    area.blocks.forEach((block, index) => {
      const ids = slots(block);

      for (const id of ids) owners.set(id, block.id);
      const start = offset;
      while (doc.seats[offset]?.entityId === block.id) offset++;
      segments.set(block.id, { area, index, ids, count: offset - start });
    });
  return { doc, segments, owners };
}

/** Own a private Plan copy. Replace complete existing blocks against the exact
 * current document. Recreate for imports, structural changes or lost provenance.
 * Documents are recursively frozen. Clone before mutating. */
export function createPlanProjection(input: Plan) {
  const owned = ownProjection(snapshot(input), snapshot);
  return {
    get view(): VenueDocumentView {
      return owned.document;
    },
    get document() {
      return owned.document;
    },
    replace: owned.replace,
  };
}

function ownProjection(
  plan: Plan,
  copyBlocks: (blocks: readonly Block[]) => readonly Block[],
) {
  let state = build(plan);
  function replace(
    expected: VenueDocumentView,
    blocks: readonly Block[],
  ): VenueDocument {
    const base = state.doc;
    if (expected !== base) throw new VenueError("CONFLICT", "投影冲突");
    const changes = copyBlocks(blocks);
    if (!changes.length) return base;
    const { segments, owners } = state;
    const dirty = new Map<string, Block>();
    let fan = false;
    for (const block of changes) {
      const s = segments.get(block.id);
      if (!s || dirty.has(block.id))
        throw new VenueError("INVALID_ARGUMENT", "对象 ID 无效 · " + block.id);
      dirty.set(block.id, block);
      if (block.layout === "fan" || s.area.blocks[s.index].layout === "fan")
        fan = true;
    }
    // A fan may change the joined state of adjacent blocks.
    if (fan) {
      const areas = plan.areas.map((a) => ({
        ...a,
        blocks: a.blocks.map((b) => dirty.get(b.id) ?? b),
      }));
      state = build({ ...plan, areas });
      plan.areas = areas;
      return state.doc;
    }
    const staged = new Map<string, { ids: string[]; doc: VenueDocument }>();
    const added = new Set<string>();
    let total = owners.size;
    for (const block of changes) {
      const s = segments.get(block.id)!;
      const doc = freeze(
        toVenueDocument({
          ...plan,
          features: undefined,
          areas: [{ ...s.area, blocks: [block] }],
        }),
      );
      const ids = slots(block);
      total += ids.length - s.ids.length;
      for (const id of ids) {
        const owner = owners.get(id);
        if (added.has(id) || segments.has(id) || (owner && !dirty.has(owner)))
          throw new VenueError("INVALID_DOCUMENT", "座位 ID 重复 · " + id);
        added.add(id);
      }
      staged.set(block.id, { ids, doc });
    }
    if (total > DOCUMENT_SLOT_LIMIT)
      throw new VenueError("INVALID_DOCUMENT", "座位槽位超限");
    const entities: VenueDocument["entities"] = [];
    const seats: VenueDocument["seats"] = [];
    let offset = 0;
    for (const entity of base.entities) {
      const next = staged.get(entity.id)?.doc;
      const count = segments.get(entity.id)!.count;
      entities.push(next ? next.entities[0] : entity);
      const source = next?.seats ?? base.seats;
      const start = next ? 0 : offset;
      for (
        let i = start, end = start + (next ? source.length : count);
        i < end;
        i++
      )
        seats.push(source[i]);
      offset += count;
    }
    // Commit only after the whole batch validates. Release all old IDs before swaps.
    for (const id of dirty.keys())
      for (const old of segments.get(id)!.ids) owners.delete(old);
    for (const [id, { ids, doc }] of staged) {
      const s = segments.get(id)!;
      for (const key of ids) owners.set(key, id);
      s.ids = ids;
      s.count = doc.seats.length;
      s.area.blocks[s.index] = dirty.get(id)!;
    }
    Object.freeze(entities);
    Object.freeze(seats);
    return (state.doc = Object.freeze({ ...base, entities, seats }));
  }
  return {
    get document() {
      return state.doc;
    },
    replace,
    // A preview may include reverted edits. Verify against the last projected
    // Plan, not the transaction label or just the most recent change set.
    refreshFeatures(next: Plan) {
      if (
        (!next.features && !plan.features) ||
        !sameValue(
          { ...plan, features: undefined },
          { ...next, features: undefined },
        )
      )
        return false;
      // Use the regular validator and snapshot with only floor metadata.
      const { features } = toVenueDocument({
        ...next,
        areas: next.areas.map((a) => ({ ...a, blocks: [] })),
      });
      const doc = { ...state.doc };
      if (features) doc.features = freeze(features);
      else delete doc.features;
      plan.features = next.features;
      state.doc = Object.freeze(doc);
      return true;
    },
  };
}

/**
 * Read a frozen projection of editor changes. Pending edits are projected on
 * demand. Make changes through the editor and read after it publishes them.
 * Dispose the projection when the host no longer needs it.
 */
export function createEditorProjection(
  editor: Pick<Editor, "plan" | "exportPlan" | "lastChange" | "on">,
) {
  function rebuild() {
    // Export uses the editor's serialization contract, including reactive hosts.
    const plan = editor.exportPlan();
    if (projection.refreshFeatures(plan)) return projection;
    return ownProjection(plan, clone);
  }
  let projection = ownProjection(editor.exportPlan(), clone);
  let observed = editor.lastChange;
  let applied = observed;
  let preview = observed?.source === "preview";
  let full = false;
  let disposed = false;
  const dirty = new Set<string>();

  function track(change?: EditorChangeSet) {
    if (change && change === observed) return;
    observed = change;
    const wasPreview = preview;
    preview = change?.source === "preview";
    if (
      wasPreview ||
      !change ||
      change.full ||
      change.source === "preview" ||
      change.source === "cancel" ||
      change.domains.includes("structure")
    ) {
      full = true;
      dirty.clear();
    } else if (!full) {
      for (const id of change.blockIds) dirty.add(id);
    }
  }

  const unsubscribe = editor.on("change", track);
  return {
    get view(): VenueDocumentView {
      return this.document;
    },
    get document(): VenueDocument {
      if (disposed) return projection.document;

      // A listener registered earlier may read before track() is called.
      if (observed !== editor.lastChange) {
        track();
        observed = editor.lastChange;
        preview = observed?.source === "preview";
      }
      if (!full && applied === observed) return projection.document;

      const plan = editor.plan.value;
      const current = projection.document;
      const palette = current.presentation?.palette;
      if (
        full ||
        current.name !== plan.name ||
        palette?.length !== plan.bands.length ||
        plan.bands.some(
          ({ id, color }, i) =>
            id !== palette[i].id || color !== palette[i].color,
        )
      ) {
        projection = rebuild();
      } else if (dirty.size) {
        const blocks: Block[] = [];
        for (const area of plan.areas)
          for (const block of area.blocks)
            if (dirty.has(block.id)) blocks.push(block);
        if (blocks.length !== dirty.size) projection = rebuild();
        else projection.replace(current, blocks);
      }
      applied = observed;
      full = false;
      dirty.clear();
      return projection.document;
    },
    dispose() {
      disposed = true;
      dirty.clear();
      unsubscribe();
    },
  };
}
