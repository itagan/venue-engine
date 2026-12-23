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
export type { CacheBudget } from "./cache-budget";
import { validateLayers } from "./viewer-layers";
export type { LayerVisibility, WorldLayerOptions } from "./viewer-layers";
import { mergeViewerTheme } from "./theme";
import {
  createPixiViewer,
  type OverlayLabelMode,
  type ProjectLabelsOptions,
  type VenueDocument,
} from "./viewer";
export type { OverlayLabelMode, ProjectLabelsOptions };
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
export { diffMarkers } from "@itagan/venue-model/markers";
export type {
  SceneTarget,
  MarkerAnchor,
  MarkerOptions,
  MarkerStyle,
  ProjectedMarker,
  VenueMarker,
} from "@itagan/venue-model/markers";

type ViewerOptions = NonNullable<Parameters<typeof createPixiViewer>[1]>;
export type SceneConfig = Pick<
  ViewerOptions,
  | "renderProfile"
  | "maxResolution"
  | "cacheBudget"
  | "textureWarningBytes"
  | "chunkSize"
  | "theme"
  | "layers"
  | "grid"
  | "showRoom"
  | "showFeatures"
  | "pickableFeatures"
  | "overlayLabelMode"
  | "lod"
  | "camera"
  | "gesture"
> & { markers?: MarkerOptions };
export type SceneAppearance = Pick<
  SceneConfig,
  "theme" | "grid" | "markers" | "layers"
>;
export type ScenePreset = "default" | "performance" | "meeting";

const DEFAULT_PRESSURE_CACHE_BUDGET = {
  overviewBytes: 4 * 1024 ** 2,
  rowBytes: 12 * 1024 ** 2,
  stampBytes: 2 * 1024 ** 2,
};

const presets: Record<ScenePreset, SceneConfig> = {
  default: {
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
  performance: {
    renderProfile: "compact",
    cacheBudget: DEFAULT_PRESSURE_CACHE_BUDGET,
    textureWarningBytes: 24 * 1024 * 1024,
    markers: { limit: 20, styles: { selection: { background: "#17314d" } } },
  },
  meeting: {
    grid: true,
    cacheBudget: DEFAULT_PRESSURE_CACHE_BUDGET,
    textureWarningBytes: 24 * 1024 * 1024,
    markers: {
      styles: {
        personal: { background: "#e11d48" },
        source: { background: "#b45309" },
        guide: { background: "#1769ed" },
      },
    },
  },
};

/** Merge only data, keeping callbacks and rendering resources outside the preset. */
export function resolveSceneConfig(
  preset: ScenePreset = "default",
  ...layers: SceneConfig[]
): SceneConfig {
  if (!Object.hasOwn(presets, preset))
    throw new VenueError("INVALID_ARGUMENT", "未知场景预设");
  let config: SceneConfig = {};
  for (const next of [presets.default, presets[preset], ...layers]) {
    if (
      !next ||
      Object.keys(next).some(
        (k) =>
          ![
            "renderProfile",
            "maxResolution",
            "cacheBudget",
            "textureWarningBytes",
            "chunkSize",
            "theme",
            "grid",
            "showRoom",
            "showFeatures",
            "pickableFeatures",
            "overlayLabelMode",
            "layers",
            "lod",
            "camera",
            "gesture",
            "markers",
          ].includes(k),
      )
    )
      throw new VenueError("INVALID_ARGUMENT", "未知场景配置项");
    if (next.cacheBudget !== undefined) cacheLimits(false, next.cacheBudget);
    if (next.maxResolution !== undefined)
      resolveRenderResolution(next.maxResolution, false, 1);
    if (next.layers !== undefined) validateLayers(next.layers);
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
      lod: { ...config.lod, ...next.lod },
      theme: {
        ...mergeViewerTheme(config.theme, next.theme),
        seat: { ...config.theme?.seat, ...next.theme?.seat },
      },
      markers: { ...config.markers, ...next.markers, styles },
    };
  }
  const { limit, gap, labelMode, avoidOverlap } = config.markers!;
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
    [...Object.values(config.lod!), ...Object.values(config.gesture!)].some(
      (v) => !Number.isFinite(v) || v < 0,
    ) ||
    !Number.isSafeInteger(limit) ||
    limit! < 0 ||
    !Number.isFinite(gap) ||
    gap! < 0 ||
    !["canvas", "external"].includes(labelMode!) ||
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
 *   preset: "performance",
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
  preset?: ScenePreset;
  config?: SceneConfig;
  markers?: MarkerOptions;
  /**
   * Whether to automatically call `viewer.trimCaches()` before forwarding
   * `onTexturePressure`. Defaults to `true` for `"performance"` and `"meeting"`
   * presets, and `false` for `"default"`. Set to `false` to take full manual
   * control of cache eviction.
   */
  autoTrimOnPressure?: boolean;
};

/**
 * Create a high-performance 2D scene viewer with presets, markers, underlay
 * images, and unified pointer/keyboard interaction.
 *
 * Pass `renderHooks: { drawEntity }` to customize `object` / `stage` / `x-*`
 * entity drawing (returning `true` replaces the built-in renderer; returning
 * `false` or `void` keeps it).
 */
export function createSceneViewer(
  doc: VenueDocument,
  options: SceneViewerOptions = {},
) {
  const {
    preset,
    input: inputOptions,
    config: base = {},
    markers,
    autoTrimOnPressure,
    theme,
    grid,
    showRoom,
    showFeatures,
    pickableFeatures,
    overlayLabelMode,
    layers,
    camera,
    gesture,
    lod,
    chunkSize,
    textureWarningBytes,
    cacheBudget,
    renderProfile,
    maxResolution,
    ...hooks
  } = options;
  const shouldAutoTrim =
    autoTrimOnPressure ?? (preset === "performance" || preset === "meeting");
  const override = Object.fromEntries(
    Object.entries({
      markers,
      theme,
      grid,
      showRoom,
      showFeatures,
      pickableFeatures,
      overlayLabelMode,
      layers,
      camera,
      gesture,
      lod,
      chunkSize,
      textureWarningBytes,
      cacheBudget,
      renderProfile,
      maxResolution,
    }).filter(([, v]) => v !== undefined),
  );
  let config = resolveSceneConfig(preset, base, override);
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
  let last = "";
  let disposed = false;
  let surface: HTMLCanvasElement | undefined;
  let context: CanvasRenderingContext2D | null = null;

  const input = createSceneInput<SceneTarget>(requireActive);

  function measure(label: string) {
    context ??= document.createElement("canvas").getContext("2d");
    if (!context) return label.length * 12;
    context.font = "600 12px system-ui, sans-serif";
    return context.measureText(label).width;
  }

  function draw(frame: MarkerViewport, canvas: HTMLCanvasElement) {
    const key = JSON.stringify(frame);
    if (last === key) return;
    last = key;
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
    if (viewport && JSON.stringify(viewport) !== key) input.reset();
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
    last = "";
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
      config = resolveSceneConfig("default", config, patch);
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
