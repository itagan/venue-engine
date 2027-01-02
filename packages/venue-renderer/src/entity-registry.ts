import type { ReadView } from "@itagan/venue-model";
import { VenueError, isKnownEntityKind } from "@itagan/venue-model/viewer";
import type { EntityRenderContext, ViewerRenderHooks } from "./theme";

export interface EntitySpec {
  version?: number;
  validate?: (
    entity: ReadView<import("@itagan/venue-model").VenueEntity>,
  ) => string | undefined;
  /** Custom 2D Pixi draw hook for this entity kind. Return `true` to replace built-in rendering. */
  draw2D?: (ctx: EntityRenderContext) => boolean | void;
  /** Optional default pickable behavior when `entity.spatial?.pickable` is omitted. */
  defaultPickable?: boolean;
  /** Optional custom metadata tag for host integrations. */
  metadata?: Readonly<Record<string, unknown>>;
}

export interface EntityRegistry {
  subscribe(listener: () => void): () => void;
  register(kind: string, spec: EntitySpec): void;
  unregister(kind: string): boolean;
  get(kind: string): Readonly<EntitySpec> | undefined;
  has(kind: string): boolean;
  list(): string[];
  /** Compose registered `draw2D` hooks with optional host-provided `ViewerRenderHooks`. */
  toRenderHooks(base?: ViewerRenderHooks): ViewerRenderHooks;
}

/**
 * Declarative entity capability & rendering registry keyed by `entity.kind`
 * (built-in or `x-*` custom kinds). Framework- and business-agnostic.
 */
export function createEntityRegistry(
  initial?: Readonly<Record<string, EntitySpec>>,
): EntityRegistry {
  let specs = new Map<string, Readonly<EntitySpec>>();
  let notifying = false;
  const listeners = new Set<() => void>();
  const composed = new WeakSet<ViewerRenderHooks>();

  function publish(next: typeof specs) {
    if (notifying) throw new VenueError("CONFLICT", "实体扩展通知期间不可重入");
    const previous = specs;
    specs = next;
    notifying = true;
    try {
      // A listener can unsubscribe and resubscribe during its callback.
      for (const fn of [...listeners]) if (listeners.has(fn)) fn();
    } catch (error) {
      specs = previous;
      // Refresh all subscribers against the restored registry, preserving the rejection.
      for (const fn of [...listeners]) {
        if (!listeners.has(fn)) continue;
        try {
          fn();
        } catch {
          // One failed recovery must not prevent other subscribers from restoring.
        }
      }
      throw error;
    } finally {
      notifying = false;
    }
  }

  function register(kind: string, spec: EntitySpec): void {
    if (!isKnownEntityKind(kind)) {
      throw new VenueError("INVALID_ARGUMENT", "Entity kind must be non-empty");
    }
    if (
      !spec ||
      typeof spec !== "object" ||
      Array.isArray(spec) ||
      (spec.validate !== undefined && typeof spec.validate !== "function") ||
      (spec.draw2D !== undefined && typeof spec.draw2D !== "function") ||
      (spec.defaultPickable !== undefined &&
        typeof spec.defaultPickable !== "boolean")
    ) {
      throw new VenueError("INVALID_ARGUMENT", "无效的实体扩展配置");
    }
    if (
      spec.version !== undefined &&
      (!Number.isSafeInteger(spec.version) || spec.version < 1)
    )
      throw new VenueError("INVALID_ARGUMENT", "无效的扩展版本");
    const next = new Map(specs);
    next.set(
      kind,
      Object.freeze({
        ...spec,
        ...(spec.metadata
          ? { metadata: Object.freeze({ ...spec.metadata }) }
          : {}),
      }),
    );
    publish(next);
  }

  if (initial) {
    for (const [kind, spec] of Object.entries(initial)) {
      register(kind, spec);
    }
  }

  return {
    register,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    unregister(kind) {
      if (!specs.has(kind)) return false;
      const next = new Map(specs);
      next.delete(kind);
      publish(next);
      return true;
    },
    get: (kind: string) => specs.get(kind),
    has: (kind: string) => specs.has(kind),
    list: () => [...specs.keys()],
    toRenderHooks(base?: ViewerRenderHooks): ViewerRenderHooks {
      if (base && composed.has(base)) return base;
      const baseDrawEntity = base?.drawEntity;
      const hooks: ViewerRenderHooks = {
        ...base,
        drawEntity(ctx) {
          const spec = specs.get(ctx.entity.kind);
          if (spec?.draw2D?.(ctx) === true) return true;
          return baseDrawEntity?.(ctx);
        },
      };
      composed.add(hooks);
      return hooks;
    },
  };
}
