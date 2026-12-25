import { synchronizeFills } from "@itagan/venue-placement";
import { VenueError, type Plan } from "@itagan/venue-model";
import { remember, restore } from "./history";
import {
  diffPlanChanges,
  reconcilePlanBlocks,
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

  let lastSnapshotText = "";
  let lastSnapshotShallow: Plan | undefined;
  let activeTransaction = false;
  let txToken = 0;

  function assertNoActiveTransaction(label?: string) {
    if (activeTransaction) {
      throw new VenueError(
        "CONFLICT",
        "An active editor transaction is already in progress",
        label !== undefined ? { label } : undefined,
      );
    }
  }

  function snapshot() {
    const text = serializeState();
    lastSnapshotText = text;
    lastSnapshotShallow = shallowPlan(plan.value);
    return text;
  }

  function reset() {
    activeTransaction = false;
    txToken++;
    lastSnapshotText = "";
    lastSnapshotShallow = undefined;
    past.value = [];
    future.value = [];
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
        notify((error as Error).message);
        onChange(change);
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
    onChange(change);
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
          throw new VenueError(
            "INVALID_ARGUMENT",
            "Editor transaction has ended",
          );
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
        onChange(change);
      },
      commit() {
        if (!isActive()) {
          throw new VenueError(
            "INVALID_ARGUMENT",
            "Editor transaction has ended",
          );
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
        onChange(change);
      },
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
    );
    plan.value = restoredPlan;
    index.value = r.index;
    band.value = r.band;
    onAreaRestored(previousAreaId);
    onChange(change);
  }

  return {
    snapshot,
    commit,
    edit,
    beginTransaction,
    history,
    reset,
  };
}
