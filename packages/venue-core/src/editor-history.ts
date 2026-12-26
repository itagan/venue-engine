import { synchronizeFills } from "@itagan/venue-placement";
import { VenueError, type Plan } from "@itagan/venue-model";
import { remember, restore } from "./history";
import {
  diffPlanChanges,
  reconcilePlanBlocks,
  refreshGeometryInputs,
  type EditorChangeSet,
  type EditorTransaction,
} from "./changeset";
import type { Cell } from "./state";

export function shallowPlan(p: Plan): Plan {
  return {
    ...p,
    bands: p.bands.map((b) => ({ ...b })),
    areas: p.areas.map((a) => ({
      ...a,
      blocks: a.blocks.map((b) => ({ ...b })),
    })),
  };
}

export interface EditorHistoryDeps {
  plan: Cell<Plan>;
  index: Cell<number>;
  band: Cell<string>;
  past: Cell<string[]>;
  future: Cell<string[]>;
  serializeState: () => string;
  notify: (message: string) => void;
  onChange: (change: EditorChangeSet) => void;
  onAreaRestored: (previousAreaId: string) => void;
}

export function createEditorHistory(deps: EditorHistoryDeps) {
  const {
    plan,
    index,
    band,
    past,
    future,
    serializeState,
    notify,
    onChange,
    onAreaRestored,
  } = deps;

  let revision = 0;
  let executing = false;
  function deliver(change: EditorChangeSet) {
    revision = change.revision;
    executing = true;
    try {
      onChange(change);
    } finally {
      executing = false;
    }
  }
  function invoke(fn: () => void) {
    if (executing || fn.constructor.name === "AsyncFunction")
      throw new VenueError("CONFLICT", "编辑必须是同步且不可重入的操作");
    executing = true;
    try {
      const result: unknown = fn();
      if (result && typeof (result as { then?: unknown }).then === "function")
        throw new VenueError("INVALID_ARGUMENT", "编辑回调必须同步完成");
    } finally {
      executing = false;
    }
  }
  let activeTransaction = false;
  let txToken = 0;

  function assertNoActiveTransaction(label?: string) {
    if (activeTransaction || executing) {
      throw new VenueError(
        "CONFLICT",
        "An active editor transaction is already in progress",
        label !== undefined ? { label } : undefined,
      );
    }
  }

  function reset() {
    if (executing) throw new VenueError("CONFLICT", "编辑过程中不能切换文档");
    revision = 0;
    activeTransaction = false;
    txToken++;
    past.value = [];
    future.value = [];
  }

  type HistoryState = { plan: Plan; index: number; band: string };

  function rollback(previous: HistoryState, label?: string) {
    const restored = reconcilePlanBlocks(plan.value, previous.plan);
    const change = diffPlanChanges(
      plan.value,
      restored,
      "cancel",
      label,
      revision,
    );
    plan.value = restored;
    index.value = previous.index;
    band.value = previous.band;
    deliver(change);
  }

  function commitInternal(
    before: string,
    beforeShallow?: Plan,
    label?: string,
  ): EditorChangeSet | undefined {
    let previous: HistoryState | undefined;
    if (plan.value.areas.some((a) => a.blocks.some((b) => b.boundaryId))) {
      previous = JSON.parse(before) as HistoryState;
      try {
        synchronizeFills(plan.value, previous.plan);
      } catch (error) {
        rollback(previous, label);
        notify((error as Error).message);
        return undefined;
      }
    }
    if (before === serializeState()) return undefined;
    // SDK commands replace nested inputs, but arbitrary host callbacks can
    // combine a scalar change with an in-place mutation on another block.
    let change =
      beforeShallow && !previous
        ? diffPlanChanges(beforeShallow, plan.value, "commit", label, revision)
        : undefined;
    if (
      !change ||
      (change.kind === "meta" &&
        !change.areaIds.length &&
        !change.blockIds.length)
    ) {
      previous ??= JSON.parse(before) as HistoryState;
      refreshGeometryInputs(previous.plan, plan.value);
      change = diffPlanChanges(
        previous.plan,
        plan.value,
        "commit",
        label,
        revision,
      );
    }
    remember(past.value, before);
    future.value = [];
    deliver(change);
    return change;
  }

  function commit(before: string, label?: string): EditorChangeSet | undefined {
    assertNoActiveTransaction(label);
    return commitInternal(before, undefined, label);
  }

  function runEdit(fn: () => void, knownMutation: boolean) {
    assertNoActiveTransaction();
    const before = serializeState();
    const beforeShallow = knownMutation ? shallowPlan(plan.value) : undefined;
    const token = txToken;
    try {
      invoke(fn);
    } catch (error) {
      if (token === txToken) rollback(JSON.parse(before) as HistoryState);
      throw error;
    }
    if (token === txToken) commitInternal(before, beforeShallow);
  }

  function beginTransaction(label?: string): EditorTransaction {
    assertNoActiveTransaction(label);
    activeTransaction = true;
    const token = ++txToken;
    let active = true;
    const isActive = () => active && activeTransaction && txToken === token;
    const beforeSnapshot = serializeState();
    let lastPreview = new Set<string>();
    let baseFull: Plan | undefined;

    function cancel() {
      if (executing) throw new VenueError("CONFLICT", "预览不可重入");
      if (!isActive()) return;
      active = false;
      activeTransaction = false;
      rollback(JSON.parse(beforeSnapshot) as HistoryState, label);
    }
    return {
      get active() {
        return isActive();
      },
      ...(label !== undefined ? { label } : {}),
      preview(fn: () => void) {
        if (!isActive() || executing) {
          throw new VenueError(
            "INVALID_ARGUMENT",
            "Editor transaction has ended",
          );
        }
        try {
          invoke(fn);
        } catch (error) {
          cancel();
          throw error;
        }
        if (!isActive()) return;
        // Parse once per gesture. Keep the previous dirty blocks in the invalidation
        // set when a pointer returns to its origin, including nested in-place writes.
        baseFull ??= (JSON.parse(beforeSnapshot) as HistoryState).plan;
        const change = diffPlanChanges(
          baseFull,
          plan.value,
          "preview",
          label,
          revision,
        );
        const current = new Set(change.blockIds);
        const reverted = new Set(
          [...lastPreview].filter((id) => !current.has(id)),
        );
        refreshGeometryInputs(baseFull, plan.value, reverted);
        lastPreview = current;
        deliver(
          reverted.size
            ? Object.freeze({
                ...change,
                full: true,
                blockIds: Object.freeze([...current, ...reverted]),
              })
            : change,
        );
      },
      commit() {
        if (!isActive() || executing) {
          throw new VenueError(
            "INVALID_ARGUMENT",
            "Editor transaction has ended",
          );
        }
        active = false;
        activeTransaction = false;
        return commitInternal(beforeSnapshot, undefined, label);
      },
      cancel,
    };
  }

  function history(redo = false) {
    assertNoActiveTransaction();
    const from = redo ? future : past;
    const to = redo ? past : future;
    if (!from.value.length) return;
    const beforePlan = plan.value;
    const previousAreaId = plan.value.areas[index.value]?.id ?? "";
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
      undefined,
      revision,
    );
    plan.value = restoredPlan;
    index.value = r.index;
    band.value = r.band;
    onAreaRestored(previousAreaId);
    deliver(change);
  }

  return {
    get revision() {
      return revision;
    },
    snapshot: serializeState,
    commit,
    edit: (fn: () => void) => runEdit(fn, false),
    editKnown: (fn: () => void) => runEdit(fn, true),
    beginTransaction,
    history,
    reset,
  };
}
