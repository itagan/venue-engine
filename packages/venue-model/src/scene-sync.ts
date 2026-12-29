import {
  stageGeometry,
  type GeometryInput,
  type GeometryChecks,
} from "./geometry-update";
export { stageGeometry, type GeometryInput, type GeometryChecks };
import { VenueError } from "./errors";
import { exclusive, type createVisualChannel } from "./visual-snapshot";
import { createMarkerChannel, type VenueMarker } from "./markers";
import {
  createSeatOverlayChannel,
  createSeatStateChannel,
  type SeatOverlay,
  type SeatVisualState,
} from "./seat-state";

export interface SceneSyncTarget extends GeometryChecks {
  /** Synchronously replace the mounted target with an empty visual state.
   * Throw on failure. Asynchronous mounts must finish before creating a new sync. */
  replaceGeometry?(document: GeometryInput["document"]): void;
  patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>): void;
  /** Optional authoritative replacement. If it throws, patches are blocked
   * until a full retry or clear succeeds. Without this method even the initial
   * snapshot uses patchSeatStates and only failed IDs need repair. */
  setSeatStates?(states: ReadonlyMap<string, SeatVisualState>): void;
  patchSeatStates(
    changes: Iterable<readonly [string, SeatVisualState | null]>,
  ): void;
  patchSeatOverlays?(
    changes: Iterable<readonly [string, SeatOverlay | null]>,
  ): void;
}

export interface SceneSyncSnapshot {
  markers?: ReadonlyMap<string, VenueMarker>;
  seatStates?: ReadonlyMap<string, SeatVisualState>;
  seatOverlays?: ReadonlyMap<string, SeatOverlay>;
}

export interface SceneSyncPatch {
  markers?: Iterable<readonly [string, VenueMarker | null]>;
  seatStates?: Iterable<readonly [string, SeatVisualState | null]>;
  seatOverlays?: Iterable<readonly [string, SeatOverlay | null]>;
}

type Channel<T extends object> = ReturnType<typeof createVisualChannel<T>>;

export interface SceneSync {
  markers: Channel<VenueMarker>;
  seatStates: Channel<SeatVisualState>;
  seatOverlays: Channel<SeatOverlay> | undefined;
  snapshot(options?: { requireConfirmed?: boolean }): {
    markers: Map<string, VenueMarker>;
    seatStates: Map<string, SeatVisualState>;
    seatOverlays: Map<string, SeatOverlay>;
  };
  /** Replay confirmed state to a fresh, empty target of the same geometry. */
  fork(target: SceneSyncTarget): SceneSync;
  update(snapshot: SceneSyncSnapshot, input?: GeometryInput): boolean;
  patch(delta: SceneSyncPatch): boolean;
  clear(): void;
  /** Forget confirmation and recovery state after the host resets its target. */
  reset(): void;
}

// Preserve all floors. A target may switch floors without a geometry update.
// Build the large seat index only if a channel actually needs it.
function geometryIds({ document }: GeometryInput) {
  let seats: Set<string> | undefined;
  const entities = new Set(document.entities.map((e) => e.id));
  const floors = new Set(document.floors.map((f) => f.id));
  const seat = (id: string) =>
    (seats ??= new Set(document.seats.map((s) => s.id))).has(id);
  return { seat, entities, floors };
}

/** Direct child calls share the scene lock. Reject reentry before any sibling
 * can be changed, including a nested reset or clear during target delivery. */
function guarded<T extends object>(
  channel: Channel<T>,
  run: ReturnType<typeof exclusive>,
  requireGeometry: () => void,
): Channel<T> {
  return {
    get size() {
      return channel.size;
    },
    snapshot: (options) =>
      run(() => {
        if (options?.requireConfirmed) requireGeometry();
        return channel.snapshot(options);
      }),
    update: (input) =>
      run(() => {
        requireGeometry();
        return channel.update(input);
      }),
    patch: (input) =>
      run(() => {
        requireGeometry();
        return channel.patch(input);
      }),
    clear: () =>
      run(() => {
        requireGeometry();
        channel.clear();
      }),
    reset: () => run(channel.reset),
  };
}

/** Channels are acknowledged in order. Retry a failed patch with fresh
 * iterables or an authoritative snapshot. A failed setSeatStates replacement requires a full
 * update or clear before applying patches. Omitted channels are untouched. */
export function createSceneSync(target: SceneSyncTarget): SceneSync {
  return bindSceneSync(target);
}

function bindSceneSync(
  target: SceneSyncTarget,
  geometry?: GeometryInput,
  ids?: ReturnType<typeof geometryIds>,
): SceneSync {
  const run = exclusive();
  let geometryUnconfirmed = false;
  function requireGeometry() {
    if (geometryUnconfirmed)
      throw new VenueError("CONFLICT", "几何写入未确认，请重送几何");
  }
  const markers = createMarkerChannel(
    target,
    (_, { anchor: a }) =>
      !ids ||
      (a.kind === "point"
        ? ids.floors.has(a.floorId)
        : a.kind === "seat"
          ? ids.seat(a.id)
          : ids.entities.has(a.id)),
  );
  const seatStates = createSeatStateChannel(
    target,
    (id) => !ids || ids.entities.has(id) || ids.seat(id),
  );
  // A 3D target retains 2D-only overlay data for the return trip.
  const seatOverlays = createSeatOverlayChannel(
    {
      patchSeatOverlays: target.patchSeatOverlays?.bind(target) ?? (() => {}),
    },
    (id) => !ids || ids.seat(id),
  );
  function snapshot(options?: { requireConfirmed?: boolean }) {
    if (options?.requireConfirmed) requireGeometry();
    return {
      markers: markers.snapshot(options),
      seatStates: seatStates.snapshot(options),
      seatOverlays: seatOverlays.snapshot(options),
    };
  }
  return {
    markers: guarded(markers, run, requireGeometry),
    seatStates: guarded(seatStates, run, requireGeometry),
    seatOverlays: target.patchSeatOverlays
      ? guarded(seatOverlays, run, requireGeometry)
      : undefined,
    snapshot: (options) => run(() => snapshot(options)),
    fork(nextTarget) {
      return run(() => {
        if (nextTarget === target)
          throw new VenueError("INVALID_ARGUMENT", "需要新的视觉同步目标");
        const confirmed = snapshot({ requireConfirmed: true });
        const next = bindSceneSync(nextTarget, geometry, ids);
        next.update(confirmed);
        return next;
      });
    },
    /** Supply all desired channels on geometry replacement. Omitted channels start empty. */
    update(snapshot: SceneSyncSnapshot, input?: GeometryInput): boolean {
      return run(() => {
        let changed = false;
        if (input) {
          if (!target.replaceGeometry)
            throw new VenueError("INVALID_ARGUMENT", "缺少几何更新目标");
          const staged = stageGeometry(
            geometryUnconfirmed ? undefined : geometry,
            input,
            target,
          );
          if (staged) {
            const document = structuredClone(staged.document);
            geometryUnconfirmed = true;
            const result: unknown = target.replaceGeometry(document);
            if (
              result &&
              typeof (result as PromiseLike<unknown>).then === "function"
            )
              throw new VenueError("INVALID_ARGUMENT", "几何替换需要同步完成");
            geometry = staged;
            geometryUnconfirmed = false;
            ids = geometryIds(staged);
            markers.reset();
            seatStates.reset();
            seatOverlays.reset();
            changed = true;
          }
        }
        requireGeometry();
        if (snapshot.markers && markers.update(snapshot.markers))
          changed = true;
        if (snapshot.seatStates && seatStates.update(snapshot.seatStates))
          changed = true;
        if (snapshot.seatOverlays && seatOverlays.update(snapshot.seatOverlays))
          changed = true;
        return changed;
      });
    },
    patch(delta: SceneSyncPatch): boolean {
      return run(() => {
        requireGeometry();
        let changed = false;
        if (delta.markers && markers.patch(delta.markers)) changed = true;
        if (delta.seatStates && seatStates.patch(delta.seatStates))
          changed = true;
        if (delta.seatOverlays && seatOverlays.patch(delta.seatOverlays))
          changed = true;
        return changed;
      });
    },
    clear() {
      run(() => {
        requireGeometry();
        markers.clear();
        seatStates.clear();
        seatOverlays.clear();
      });
    },
    reset() {
      run(() => {
        geometry = undefined;
        ids = undefined;
        geometryUnconfirmed = false;
        markers.reset();
        seatStates.reset();
        seatOverlays.reset();
      });
    },
  };
}
