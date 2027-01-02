export { drawDashedPolygon } from "./dashes";
export type {
  TextStyle,
  TextRole,
  TextInput,
  TextFormatter,
  ProjectedText,
  TextProjectionOptions,
  TextInvalidation,
} from "./text";
export type { Palette as ViewerPalette } from "./shape";
import {
  createSceneInput,
  type SceneInputOptions,
} from "@itagan/venue-interaction";
export type {
  SceneInputEvent,
  SceneInputType,
  SceneInputOptions,
} from "@itagan/venue-interaction";
import {
  Container,
  Graphics,
  Text,
  Sprite,
  Texture,
  ImageSource,
} from "pixi.js";
import { VenueError } from "@itagan/venue-model/viewer";
import { cacheLimits, resolveRenderResolution } from "./cache-budget";
export type { RowCacheSkipReason } from "./row-raster";
export type { CacheBudget } from "./cache-budget";
import { validateLayers } from "./viewer-layers";
export type {
  LayerVisibility,
  LayerOptions,
  LayerHandle,
  RegisterLayer,
  ScreenLayerFrame,
  ScreenLayerOptions,
  WorldLayerOptions,
  WorldLayerFrame,
} from "./viewer-layers";
import { resolvePitch } from "./seat-pitch";
import { validateLabelMotion, paintBudget } from "./viewer-motion";
import { mergeViewerTheme } from "./theme";
import {
  createEntityRegistry,
  type EntityRegistry,
  type EntitySpec,
} from "./entity-registry";
export { createEntityRegistry, type EntityRegistry, type EntitySpec };
import type { VenueDocumentView } from "@itagan/venue-model";
import { createPixiViewer } from "./viewer";
// Keep the facade's viewer types in sync without re-exporting runtime factories.
export type {
  AdapterInitOptions,
  EntityRenderContext,
  FitOptions,
  FocusEntityOptions,
  FocusSeatOptions,
  HoverEntityListener,
  HoverListener,
  MarkerViewport,
  OverlayLabelMode,
  PixiViewerOptions,
  PointerHitListener,
  Position3,
  ProjectLabelsOptions,
  ProjectRowRailOptions,
  ProjectedLabel2D,
  ProjectedRowRailItem,
  RenderBackendInfo,
  RenderBackendPreference,
  RenderBackendType,
  RouteOverlay,
  SeatCanvasContext,
  SeatRenderContext,
  SeatVisualState,
  SpatialFeatureStyle,
  VenueDocument,
  VenueDocumentView,
  VenueEntity,
  VenueSeat,
  VenueSpatialFeature,
  ViewerBounds,
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerMarqueeOptions,
  ViewerPointerHit,
  ViewerRenderAdapter,
  ViewerRenderDiagnostics,
  ViewerRenderHooks,
  ViewerTheme,
  ViewerViewportMetrics,
  ViewerViewportState,
} from "./viewer";
import {
  createMarkerStore,
  createSceneInteraction,
  findSceneFocus,
  type SceneTarget,
  type MarkerOptions,
  type MarkerViewport,
  type VenueMarker,
  type ProjectedMarker,
} from "@itagan/venue-model/markers";
export { createMarkerSync, diffMarkers } from "@itagan/venue-model/markers";
export {
  createSeatStateSync,
  createSeatOverlaySync,
  type SeatOverlay,
  type SeatOverlayIcon,
} from "@itagan/venue-model/seat-state";
export type {
  GeometryInput,
  GeometryChecks,
  SceneSyncTarget,
  SceneSyncSnapshot,
  SceneSyncPatch,
} from "@itagan/venue-model/scene-sync";
export type {
  SceneTarget,
  MarkerAnchor,
  MarkerOptions,
  MarkerStyle,
  ProjectedMarker,
  VenueMarker,
} from "@itagan/venue-model/markers";

type ViewerOptions = NonNullable<Parameters<typeof createPixiViewer>[1]>;
const configKeys = [
  "renderProfile",
  "maxResolution",
  "cacheBudget",
  "textureWarningBytes",
  "chunkSize",
  "theme",
  "layers",
  "grid",
  "showRoom",
  "showFeatures",
  "pickableFeatures",
  "overlayLabelMode",
  "lod",
  "camera",
  "gesture",
  "minHitRadiusPx",
  "renderBackend",
] as const satisfies readonly (keyof ViewerOptions)[];
export type SceneConfig = Pick<ViewerOptions, (typeof configKeys)[number]> & {
  markers?: MarkerOptions;
};
export type SceneAppearance = Pick<
  SceneConfig,
  "theme" | "grid" | "markers" | "layers"
>;
/**
 * Built-in scale & device capability profiles (business-agnostic):
 * - `auto`: adaptive defaults for general venues.
 * - `compact`: memory-constrained / mobile-friendly cache & texture budgets.
 * - `balanced`: crisp mid-to-large venues with grid & rich marker budgets.
 * - `high-density`: 50k–100k seat arenas prioritizing compact raster & aggressive caching.
 */
export type ScaleProfile = "auto" | "compact" | "balanced" | "high-density";

const DEFAULT_PRESSURE_CACHE_BUDGET = {
  overviewBytes: 4 * 1024 ** 2,
  rowBytes: 12 * 1024 ** 2,
  stampBytes: 2 * 1024 ** 2,
};

const BUILTIN_PROFILES: Readonly<Record<ScaleProfile, SceneConfig>> = {
  auto: {
    renderProfile: "auto",
    grid: false,
    markers: {
      limit: 100,
      gap: 4,
      avoidOverlap: true,
      labelMode: "canvas",
      styles: { default: { background: "#1769ed", color: "#ffffff" } },
    },
  },
  compact: {
    renderProfile: "compact",
    cacheBudget: DEFAULT_PRESSURE_CACHE_BUDGET,
    textureWarningBytes: 24 * 1024 * 1024,
    markers: { limit: 24, styles: { selection: { background: "#17314d" } } },
  },
  balanced: {
    renderProfile: "auto",
    grid: true,
    cacheBudget: DEFAULT_PRESSURE_CACHE_BUDGET,
    textureWarningBytes: 24 * 1024 * 1024,
    markers: { limit: 100 },
  },
  "high-density": {
    renderProfile: "compact",
    cacheBudget: {
      ...DEFAULT_PRESSURE_CACHE_BUDGET,
      releaseInactive: true,
    },
    textureWarningBytes: 28 * 1024 * 1024,
    markers: { limit: 20, styles: { selection: { background: "#17314d" } } },
  },
};

/** A host owns the registry. No mutable process-wide configuration is consulted. */
export function createSceneProfiles() {
  const custom = new Map<string, SceneConfig>();
  function resolve(name: string = "auto", ...layers: SceneConfig[]) {
    const registered = custom.get(name);
    return registered
      ? resolveSceneConfig("auto", registered, ...layers)
      : resolveSceneConfig(name, ...layers);
  }
  return {
    define(name: string, config: SceneConfig) {
      const key = typeof name === "string" ? name.trim() : "";
      if (!key || Object.hasOwn(BUILTIN_PROFILES, key) || custom.has(key))
        throw new VenueError("INVALID_ARGUMENT", "档位名称无效或重复", {
          profile: name,
        });
      custom.set(key, resolveSceneConfig("auto", config));
      return resolve(key);
    },
    resolve,
    list: () => [...Object.keys(BUILTIN_PROFILES), ...custom.keys()],
    remove: (name: string) => custom.delete(name),
    clear: () => custom.clear(),
  };
}

/** Copy plain data only. Undefined leaves a previous layer intact. */
function copyData(value: unknown, depth = 0): unknown {
  if (depth > 12) throw new VenueError("INVALID_ARGUMENT", "场景配置嵌套过深");
  if (
    typeof value === "string" ||
    typeof value === "boolean" ||
    Number.isFinite(value)
  )
    return value;
  if (Array.isArray(value)) return value.map((v) => copyData(v, depth + 1));
  if (
    !value ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    throw new VenueError("INVALID_ARGUMENT", "场景配置应为纯数据");
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([key, v]) => {
        if (["__proto__", "constructor", "prototype"].includes(key))
          throw new VenueError("INVALID_ARGUMENT", "场景配置键无效");
        return [key, copyData(v, depth + 1)];
      }),
  );
}

export function resolveSceneConfig(
  profile: string = "auto",
  ...layers: SceneConfig[]
): SceneConfig {
  if (!Object.hasOwn(BUILTIN_PROFILES, profile))
    throw new VenueError("INVALID_ARGUMENT", "Unknown scene profile", {
      profile,
    });
  const resolved = BUILTIN_PROFILES[profile as ScaleProfile];
  let config: SceneConfig = {};
  for (const layer of [BUILTIN_PROFILES.auto, resolved, ...layers]) {
    const next = copyData(layer) as SceneConfig;
    if (
      !next ||
      typeof next !== "object" ||
      Array.isArray(next) ||
      Object.keys(next).some((k) => ![...configKeys, "markers"].includes(k))
    )
      throw new VenueError("INVALID_ARGUMENT", "未知场景配置项");
    if (
      next.minHitRadiusPx !== undefined &&
      (!Number.isFinite(next.minHitRadiusPx) || next.minHitRadiusPx < 0)
    )
      throw new VenueError("INVALID_ARGUMENT", "命中半径无效");
    const backend = next.renderBackend;
    if (backend !== undefined && backend !== "auto") {
      const chain = typeof backend === "string" ? [backend] : backend;
      if (
        !Array.isArray(chain) ||
        !chain.length ||
        chain.some((k) => !["webgl", "webgpu", "canvas"].includes(k))
      )
        throw new VenueError("INVALID_ARGUMENT", "渲染后端无效");
    }
    if (next.cacheBudget !== undefined) cacheLimits(false, next.cacheBudget);
    if (next.maxResolution !== undefined)
      resolveRenderResolution(next.maxResolution, false, 1);
    if (next.layers !== undefined) validateLayers(next.layers);
    const lod = { ...config.lod, ...next.lod };
    const motion = next.lod?.hideSeatLabelsDuring;
    validateLabelMotion(motion);
    resolvePitch(lod.seatLabelPitch);
    paintBudget(lod.chunkPaintBudgetMs);
    if (motion)
      lod.hideSeatLabelsDuring = {
        ...config.lod?.hideSeatLabelsDuring,
        ...motion,
      };
    const styles = { ...config.markers?.styles };
    for (const [key, value] of Object.entries(next.markers?.styles ?? {})) {
      if (
        !key.trim() ||
        key === "__proto__" ||
        !value ||
        Object.values(value).some((v) => typeof v !== "string" || !v.trim())
      )
        throw new VenueError("INVALID_ARGUMENT", "标记样式键无效");
      styles[key] = { ...styles[key], ...value };
    }
    config = {
      ...config,
      ...next,
      layers: { ...config.layers, ...next.layers },
      cacheBudget: { ...config.cacheBudget, ...next.cacheBudget },
      camera: { ...config.camera, ...next.camera },
      gesture: { ...config.gesture, ...next.gesture },
      lod,
      theme: mergeViewerTheme(config.theme, next.theme),
      markers: { ...config.markers, ...next.markers, styles },
    };
  }
  const { limit, gap, labelMode, avoidOverlap, seatPlacement } =
    config.markers!;
  const { minScale = 0.001, maxScale = 10 } = config.camera!;
  if (
    typeof config.grid !== "boolean" ||
    (config.showRoom !== undefined && typeof config.showRoom !== "boolean") ||
    (config.showFeatures !== undefined &&
      typeof config.showFeatures !== "boolean") ||
    (config.pickableFeatures !== undefined &&
      typeof config.pickableFeatures !== "boolean") ||
    (config.overlayLabelMode !== undefined &&
      !["canvas", "external", "none"].includes(config.overlayLabelMode)) ||
    [config.textureWarningBytes, config.chunkSize].some(
      (v) => v !== undefined && (!Number.isSafeInteger(v) || v < 1),
    ) ||
    Object.entries(config.lod!).some(([key, v]) => {
      if (key === "hideSeatLabelsDuring" || key === "seatLabelPitch")
        return false; // validated per layer before merging
      if (key === "seatLabelPolicy")
        return !["auto", "settle", "never"].includes(v as string);
      if (key === "deferDetailDuringTransition" || key === "showRowLabels")
        return typeof v !== "boolean";
      return typeof v !== "number" || !Number.isFinite(v) || v < 0;
    }) ||
    Object.values(config.gesture!).some((v) => !Number.isFinite(v) || v < 0) ||
    !Number.isSafeInteger(limit) ||
    limit! < 0 ||
    !Number.isFinite(gap) ||
    gap! < 0 ||
    !["canvas", "external"].includes(labelMode!) ||
    (seatPlacement !== undefined &&
      !["auto", "compact", "stack"].includes(seatPlacement)) ||
    typeof avoidOverlap !== "boolean" ||
    ![minScale, maxScale].every(Number.isFinite) ||
    minScale <= 0 ||
    maxScale < minScale ||
    !["auto", "quality", "compact"].includes(config.renderProfile!)
  )
    throw new VenueError("INVALID_ARGUMENT", "场景配置无效");
  return config;
}

/**
 * Options for {@link createSceneViewer}.
 *
 * Custom entity rendering is supported via `renderHooks: { drawEntity }`.
 * Return `true` to take over drawing `object` / `stage` / `x-*` entities;
 * return `false` or `void` to fall back to the built-in renderer:
 * ```ts
 * createSceneViewer(doc, {
 *   profile: "high-density",
 *   renderHooks: {
 *     drawEntity({ entity, width, height, graphics }) {
 *       if (entity.kind !== "x-custom") return false;
 *       graphics.rect(-width / 2, -height / 2, width, height).fill("#94a3b8");
 *       return true;
 *     },
 *   },
 * });
 * ```
 */
export type SceneViewerOptions = Omit<ViewerOptions, "screenOverlay"> & {
  input?: Omit<SceneInputOptions, "mouseTapSlop" | "touchTapSlop"> & {
    focusable?: (target: SceneTarget) => boolean;
  };
  profile?: ScaleProfile | (string & {});
  profiles?: ReturnType<typeof createSceneProfiles>;
  config?: SceneConfig;
  markers?: MarkerOptions;
  entityRegistry?: EntityRegistry;
  /**
   * Whether to automatically call `viewer.trimCaches()` before forwarding
   * `onTexturePressure`. Defaults to `true` for `"compact"`, `"balanced"`, and
   * `"high-density"` profiles, and `false` for `"auto"`.
   */
  autoTrimOnPressure?: boolean;
};

/**
 * Create a high-performance 2D scene viewer with scale profiles, markers, underlay
 * images, entity registries, and unified pointer/keyboard interaction.
 */
export function createSceneViewer(
  doc: VenueDocumentView,
  options: SceneViewerOptions = {},
) {
  const {
    profile = "auto",
    input: inputOptions,
    config: base = {},
    profiles,
    entityRegistry,
    autoTrimOnPressure,
    renderHooks,
    ...creation
  } = options;
  const hooks = { ...creation };
  const override: SceneConfig = { markers: creation.markers };
  delete hooks.markers;
  for (const key of configKeys) {
    if (creation[key] !== undefined)
      Object.assign(override, { [key]: creation[key] });
    delete hooks[key];
  }
  const shouldAutoTrim =
    autoTrimOnPressure ??
    (profile === "compact" ||
      profile === "balanced" ||
      profile === "high-density");
  let config = (profiles?.resolve ?? resolveSceneConfig)(
    profile,
    base,
    override,
  );
  const background = new Container();
  background.eventMode = "none";
  const unit = doc.presentation?.metersPerUnit ?? 0.03;
  const plans = new Map<Sprite, string>();
  function clearPlans() {
    for (const sprite of plans.keys())
      sprite.destroy({ texture: true, textureSource: true });
    plans.clear();
  }
  const layer = new Container();
  layer.eventMode = "none";
  const graphics = new Graphics();
  layer.addChild(graphics);
  const texts: Text[] = [];
  let viewport: MarkerViewport | undefined;
  let projected: ProjectedMarker[] = [];
  let dirtyFrame = true;
  let disposed = false;
  let surface: HTMLCanvasElement | undefined;
  let context: CanvasRenderingContext2D | null = null;

  const input = createSceneInput<SceneTarget>(requireActive);

  function sameViewport(
    a: MarkerViewport | undefined,
    b: MarkerViewport,
  ): boolean {
    return (
      a !== undefined &&
      a.width === b.width &&
      a.height === b.height &&
      a.originX === b.originX &&
      a.originY === b.originY &&
      a.scale === b.scale &&
      a.floorId === b.floorId
    );
  }

  function measure(label: string) {
    context ??= document.createElement("canvas").getContext("2d");
    if (!context) return label.length * 12;
    context.font = "600 12px system-ui, sans-serif";
    return context.measureText(label).width;
  }

  function draw(frame: MarkerViewport, canvas: HTMLCanvasElement) {
    const unchanged = sameViewport(viewport, frame);
    if (!dirtyFrame && unchanged) return;
    dirtyFrame = false;
    if (surface !== canvas)
      input.attach(canvas, {
        ...config.gesture,
        ...inputOptions,
        enabled: () =>
          viewer.textureBudget().status === "ready" &&
          inputOptions?.enabled?.() !== false,
        externalTap: true,
        pick: (e) => pickTarget(e),
        navigate(from, key) {
          if (!viewport || viewer.floorId !== viewport.floorId) return;
          return findSceneFocus(
            viewport.width,
            viewport.height,
            from,
            key,
            (accept) => {
              const offer = (x: number, y: number, target: SceneTarget) => {
                if (inputOptions?.focusable?.(target) !== false)
                  accept(x, y, target);
              };
              for (const m of projected) {
                const anchor = m.interactive && store.anchor(m.id);
                if (anchor)
                  offer(m.x, m.y, { kind: "marker", id: m.id, anchor });
              }
              viewer.visitTargets(offer);
            },
          );
        },
        activate: interaction.dispatch,
      });
    // Camera changes invalidate input synchronously in the viewer. A delayed
    // overlay draw must not cancel a press that began after the last movement.
    if (viewport && viewport.floorId !== frame.floorId) input.reset();
    surface = canvas;
    viewport = frame;
    for (const [sprite, floor] of plans)
      sprite.visible = frame.floorId === floor;
    projected = store.project(frame, config.markers!, measure);
    interaction.frame(projected);
    graphics.clear();
    const count =
      config.markers?.labelMode === "external" ? 0 : projected.length;
    for (let i = 0; i < count; i++) {
      const p = projected[count - 1 - i];
      graphics
        .roundRect(p.x - p.width / 2, p.y - p.height / 2, p.width, p.height, 11)
        .fill(p.background);
      if (!texts[i]) {
        const text = new Text({
          style: {
            fontSize: 12,
            fontWeight: "600",
            fontFamily: "system-ui, sans-serif",
          },
        });
        text.anchor.set(0.5);
        texts.push(layer.addChild(text));
      }
      const text = texts[i];
      text.visible = true;
      text.text = p.label;
      text.position.set(p.x, p.y);
      text.style.fill = p.color;
      text.scale.set(1);
      if (text.width > p.width - 8)
        text.scale.x = Math.max(0, p.width - 8) / text.width;
    }
    for (let i = count; i < texts.length; i++) texts[i].visible = false;
  }

  const viewer = createPixiViewer(doc, {
    ...config,
    ...hooks,
    entityRegistry,
    renderHooks: entityRegistry
      ? entityRegistry.toRenderHooks(renderHooks)
      : renderHooks,
    onTexturePressure: shouldAutoTrim
      ? (bytes) => {
          viewer.trimCaches();
          hooks.onTexturePressure?.(bytes);
        }
      : hooks.onTexturePressure,
    screenOverlay: { layer, draw, background, resetInput: () => input.reset() },
    onBeforePick(hit, event) {
      if (input.consume(event) || inputOptions?.enabled?.() === false)
        return false;
      if (hooks.onBeforePick?.(hit, event) === false) return false;
      const target = pickTarget(event, hit);
      if (target && surface) {
        const rect = surface.getBoundingClientRect();
        input.emit("activate", event.pointerType, {
          target,
          x: ((event.clientX - rect.left) * surface.clientWidth) / rect.width,
          y: ((event.clientY - rect.top) * surface.clientHeight) / rect.height,
        });
      }
      if (interaction.dispatch(target)?.kind === "marker") return false;
    },
  });
  const store = createMarkerStore(doc, viewer.getSeat);
  const interaction = createSceneInteraction(() => {
    requireActive();
    if (viewport?.floorId !== viewer.floorId) interaction.frame();
  }, store.anchor);

  function pickTarget(
    event: { clientX: number; clientY: number },
    known?: ReturnType<typeof viewer.hitTest>,
  ): SceneTarget | undefined {
    requireActive();
    const rect = surface?.getBoundingClientRect();
    if (!rect?.width || !rect.height || !viewport) return;
    const x = ((event.clientX - rect.left) * viewport.width) / rect.width;
    const y = ((event.clientY - rect.top) * viewport.height) / rect.height;
    if (x < 0 || y < 0 || x > viewport.width || y > viewport.height) return;
    return interaction.resolve(x, y, () => {
      const hit = known ?? viewer.hitTest(event);
      if (!hit.entityId) return;
      if (hit.placeId && hit.placeId !== hit.entityId)
        return { kind: "seat", id: hit.placeId, entityId: hit.entityId };
      return { kind: "entity", id: hit.entityId, entityKind: hit.kind };
    });
  }
  const dispose = viewer.destroy;
  function requireActive() {
    if (disposed) throw new VenueError("DISPOSED", "场景已释放");
  }
  function refresh() {
    dirtyFrame = true;
    projected = [];
    interaction.frame();
    viewer.invalidate();
  }
  return Object.assign(viewer, {
    /** Host owns decoded images. Never fetch URLs from untrusted documents. */
    setUnderlayImages(
      images: ReadonlyMap<string, HTMLImageElement | HTMLCanvasElement>,
    ) {
      requireActive();
      clearPlans();
      for (const u of doc.underlays ?? []) {
        const resource = images.get(u.url);
        if (!resource) continue;
        const sprite = new Sprite(
          new Texture({ source: new ImageSource({ resource }) }),
        );
        sprite.anchor.set(0.5);
        sprite.position.set(
          (u.position?.x ?? 0) / unit,
          (u.position?.z ?? 0) / unit,
        );
        sprite.angle = u.rotation ?? 0;
        sprite.alpha = u.opacity ?? 1;
        sprite.width = u.width / unit;
        sprite.height = u.depth / unit;
        sprite.visible = viewer.floorId === u.floorId;
        plans.set(background.addChild(sprite), u.floorId);
      }
      viewer.invalidate();
    },
    setMarkers(items: readonly VenueMarker[]) {
      requireActive();
      store.update(
        items.map((m) => [m?.id, m] as const),
        true,
      );
      refresh();
    },
    patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>) {
      requireActive();
      if (store.update(changes, false, viewport)) refresh();
    },
    projectMarkers() {
      return viewport?.floorId === viewer.floorId
        ? projected.map((p) => ({ ...p }))
        : [];
    },
    ...interaction.api,
    onInteraction: input.onInteraction,
    pickTarget: (event: { clientX: number; clientY: number }) =>
      pickTarget(event),
    patchAppearance(patch: SceneAppearance) {
      requireActive();
      if (
        Object.keys(patch).some(
          (k) => !["theme", "grid", "markers", "layers"].includes(k),
        )
      )
        throw new VenueError("INVALID_ARGUMENT", "此配置需要重建场景");
      config = resolveSceneConfig("auto", config, patch);
      for (const [id, visible] of Object.entries(patch.layers ?? {}))
        viewer.setLayerVisible(id, visible);
      if (patch.theme) viewer.setTheme(patch.theme);
      if (patch.grid !== undefined) viewer.setGrid(patch.grid);
      if (patch.theme || patch.markers) refresh();
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      input.destroy();
      interaction.clear();
      viewport = undefined;
      store.clear();
      projected = [];
      texts.length = 0;
      surface = undefined;
      context = null;
      clearPlans();
      dispose();
      if (!background.destroyed) background.destroy();
      if (!layer.destroyed) layer.destroy({ children: true });
    },
  });
}
export type { ReadView } from "@itagan/venue-model";
