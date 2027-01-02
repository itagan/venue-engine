export { drawDashedPolygon } from "./dashes";
import { stageGeometry } from "@itagan/venue-model/scene-sync";
import { createEditorTools } from "./editor-tools";
export type { EditorTool, ToolPoint } from "./editor-tools";
import {
  cacheLimits,
  cacheUsage,
  resolveRenderResolution,
} from "./cache-budget";
export type { CacheBudget } from "./cache-budget";
import { createSceneLayers } from "./viewer-layers";
export type {
  WorldLayerOptions,
  WorldLayerFrame,
  ScreenLayerFrame,
  ScreenLayerOptions,
  LayerOptions,
  LayerHandle,
  RegisterLayer,
} from "./viewer-layers";
import { editorFrames } from "./editor-frame";
import { Application, Container, Graphics } from "pixi.js";
import { CameraContainer } from "./camera";
import { isObjectLikeKind, VenueError } from "@itagan/venue-model/viewer";
import {
  objectGesture,
  selectionBounds,
  type EditObject,
} from "@itagan/venue-interaction";
import {
  createObjectSpaceController,
  syncPreviewTransforms,
  type SpaceDragState,
} from "./objects-space";
import { bindObjectKeyboard } from "./objects-keyboard";
import { draftingLayer, type Markup } from "./drafting";
export type { DraftTools, DraftEvent, DraftingTheme } from "./drafting";
import { drawBlockSelection } from "./editor-handles";
export type { EditorHandleTheme } from "./editor-handles";
import { drawObjectSelectionOverlay } from "./object-overlay";
import { drawDocumentSpatialLayers, roomRectPx } from "./spatial-layer";
import type { EntityRenderContext, ViewerRenderHooks } from "./theme";
export type { EntityRenderContext, ViewerRenderHooks };
import {
  createEntityRegistry,
  type EntityRegistry,
  type EntitySpec,
} from "./entity-registry";
export { createEntityRegistry, type EntityRegistry, type EntitySpec };

import { createOverview } from "./overview";
import { createLayer, fitScene } from "./layer";
import type { DrawShape } from "./shape";
import { projectDocument } from "./project";
import {
  createObjectPreview,
  type ObjectPreviewShape,
  type ObjectPreviewStyle,
} from "./object-preview";
export type { ObjectPreviewShape, ObjectPreviewStyle };
import type {
  MarkerOptions,
  ProjectedMarker,
  VenueMarker,
} from "@itagan/venue-model/markers";
export type { MarkerOptions, ProjectedMarker, VenueMarker };
import { createObjectMarkers } from "./object-markers";
import { bindObjectCanvasEvents } from "./objects-events";
import {
  createObjectEditorViewport,
  shouldRefitOnResize,
  type ObjectEditorViewportState,
} from "./objects-viewport";
import type {
  FitOptions,
  FocusEntityOptions,
  ViewerBounds,
} from "./viewer-types";
export type {
  FitOptions,
  FocusEntityOptions,
  ObjectEditorViewportState,
  ViewerBounds,
};
import { sanitizeFitOptions } from "./viewer-camera";

import {
  type ObjectEditorOptions,
  type ObjectIntent,
  type ObjectSnapshot,
} from "./objects-types";
export type { ObjectEditorOptions, ObjectIntent, ObjectSnapshot };
type Gesture = ReturnType<typeof objectGesture>;

/** Only projected shapes are mutable. Replacing a snapshot aborts any pending edit. */
export async function mountObjectEditor(
  host: HTMLElement,
  initial: ObjectSnapshot,
  options: ObjectEditorOptions,
) {
  const limits = cacheLimits(false, options.cacheBudget);
  const renderHooks = options.entityRegistry
    ? options.entityRegistry.toRenderHooks(options.renderHooks)
    : options.renderHooks;
  const app = new Application();
  await app.init({
    autoStart: false,
    backgroundAlpha: 0,
    antialias: true,
    resolution: resolveRenderResolution(options.maxResolution, false),
    autoDensity: true,
    preference: "webgl",
  });
  const canvas = app.canvas;
  canvas.style.touchAction = "none";
  canvas.tabIndex = 0;
  canvas.setAttribute(
    "aria-label",
    options.labels?.canvasAriaLabel ?? "二维桌椅编辑画布",
  );
  const view = new CameraContainer();
  app.stage.addChild(view);
  const roomLayer = new Graphics();
  roomLayer.eventMode = "none";
  const featuresLayer = new Graphics();
  featuresLayer.eventMode = "none";
  let renderedSpatialKey = "";
  const detail = new Container();
  const layer = createLayer(
    detail,
    undefined,
    false,
    options.theme
      ? (g, o, w, h, cy) => drawBlockSelection(g, o, w, h, cy, options.theme)
      : drawBlockSelection,
    limits.rowBytes,
  );
  const overview = createOverview(Math.sqrt(limits.overviewBytes / 4));

  // Read-only ghosts sit above entities and below selection handles.
  const previewLayer = new Graphics();
  const ghosts = createObjectPreview(previewLayer);
  const overlay = new Graphics();
  const hud = options.tools
    ? draftingLayer(canvas, options.labels?.canvasAriaLabel, options.theme)
    : undefined;
  if (hud) app.stage.addChild(hud.sprite);
  let marks: Markup = {},
    references: EditObject[] = [];
  let space: SpaceDragState | undefined;
  let hold: { key: string; fast: boolean; ticks: number } | undefined;
  let ready = false;
  let lastViewKey = "";
  const events = new AbortController(),
    config = { signal: events.signal };
  let snapshot: ObjectSnapshot, shapes: DrawShape[];
  let objects: EditObject[] = [],
    scale = 1,
    baseScale = 1,
    selection: string[] = [];
  const byId = new Map<string, EditObject>();
  let session: { pointer: number; gesture: Gesture } | undefined;
  let pan: { pointer: number; x: number; y: number } | undefined;
  let preview: ReturnType<Gesture> | undefined;
  let tables: DrawShape[] = [];
  const projected = new Map<string, DrawShape["b"]>();
  let previous = new Set<string>();
  let compactShapes: DrawShape[] | undefined;
  function updatePreview(
    moved: Set<string>,
    change: ReturnType<Gesture>["change"],
  ) {
    if (syncPreviewTransforms(projected, byId, previous, moved, change)) {
      compactShapes = undefined;
    }
    previous = moved;
  }
  function paint() {
    const start = performance.now();
    const zoom = view.scale.x;
    const ids = preview?.ids ?? selection,
      change = preview?.change;
    const moved = new Set(change?.ids);
    updatePreview(moved, change);
    const compact = tables.length > 0 && zoom < 0.42;
    if (limits.releaseInactive && !compact && overview.pixels)
      overview.release();
    if (limits.releaseInactive && compact && !overview.sprite.visible)
      layer.release();
    overview.sprite.visible = compact;
    if (compact)
      overview.draw(
        tables,
        snapshot.document.presentation?.palette ?? [],
        moved,
      );
    const activeFloor =
      snapshot.floorId ?? snapshot.document.floors[0]?.id ?? "";
    renderedSpatialKey = drawDocumentSpatialLayers(
      roomLayer,
      featuresLayer,
      snapshot.document,
      activeFloor,
      scale,
      zoom,
      renderedSpatialKey,
      options.theme,
      0,
      options.showRoom !== false,
      options.showFeatures !== false,
    );
    layer.draw(
      app,
      view,
      compact
        ? (compactShapes ??= shapes.filter(
            ({ b }) =>
              moved.has(b.id) || !(b.kind === "table" || b.kind === "rows"),
          ))
        : shapes,
      snapshot.document.presentation?.palette ?? [],
      new Set(),
      zoom >= 1.65,
      undefined,
      !!hud,
      undefined,
      undefined,
      renderHooks,
    );
    ghosts.draw(activeFloor, scale, zoom);
    const chosen = new Set(ids);
    drawObjectSelectionOverlay(overlay, {
      ids,
      chosen,
      projected,
      byId,
      zoom,
      marquee: preview?.marquee,
      guides: preview?.guides,
      showGuides: !hud,
    });
    if (hud && options.tools)
      hud.paint(
        options.tools(),
        shapes,
        chosen,
        view,
        zoom,
        scale,
        { ...marks, guides: preview?.guides ?? marks.guides },
        compact,
      );
    layers.draw(activeFloor, app.screen);
    app.render();
    if (ready && options.onViewChange) {
      const viewKey = `${activeFloor}|${zoom}|${view.x}|${view.y}`;
      if (viewKey !== lastViewKey) {
        lastViewKey = viewKey;
        options.onViewChange({
          floorId: activeFloor,
          scale: zoom,
          x: view.x,
          y: view.y,
        });
      }
    }
    options.onRender?.(performance.now() - start, !!change);
  }
  const layers = createSceneLayers(
    {
      room: [roomLayer],
      features: [featuresLayer],
      venue: [detail, overview.sprite],
      overlays: [previewLayer, overlay],
    },
    {},
    draw,
    () => scale,
    options.onError,
  );
  layers.attach(view);
  const queue = editorFrames(paint, cancel, layers.invalidate);
  function draw() {
    queue.request();
  }
  const toolsPort = createEditorTools({
    onError: options?.onError,
    native() {
      const t = options.tools?.();
      return t?.measure
        ? "measure"
        : t?.draw
          ? "draw"
          : t?.preset
            ? "place"
            : "select";
    },
    project: metres,
    enabled: options.enabled,
    cancel,
  });
  queue.attach(canvas);
  toolsPort.attach(canvas);
  function cancel() {
    toolsPort.cancel();
    const id = session?.pointer ?? pan?.pointer ?? space?.pointer;
    space = undefined;
    hold = undefined;
    marks = {};
    pan = undefined;
    session = undefined;
    preview = undefined;
    if (id !== undefined && canvas.hasPointerCapture(id))
      canvas.releasePointerCapture(id);
    draw();
  }
  function visibleRoom() {
    const room = snapshot.document.room;
    return room && options.showRoom !== false
      ? roomRectPx(room, scale)
      : undefined;
  }
  function fit(fitOptions?: FitOptions | Event) {
    cancel();
    const safeOptions = sanitizeFitOptions(fitOptions);
    const scaledOptions =
      safeOptions?.bounds && scale > 0
        ? {
            ...safeOptions,
            bounds: {
              minX: safeOptions.bounds.minX * scale,
              maxX: safeOptions.bounds.maxX * scale,
              minZ: safeOptions.bounds.minZ * scale,
              maxZ: safeOptions.bounds.maxZ * scale,
            },
          }
        : safeOptions;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    if (app.screen.width !== width || app.screen.height !== height)
      app.renderer.resize(width, height);
    view.resize(app.screen.width, app.screen.height);
    baseScale = fitScene(app, view, shapes, visibleRoom(), scaledOptions);
  }
  function select(ids: readonly string[]) {
    if (hold || session || space) cancel();
    selection = ids.filter((id) => byId.has(id));
    draw();
  }
  function update(next: ObjectSnapshot, force = false) {
    const staged = stageGeometry(force ? undefined : snapshot, next, options);
    if (!staged) {
      cancel();
      const locked = new Set(next.locked);
      for (const o of objects) o.locked = locked.has(o.id);
      snapshot = {
        ...next,
        document: snapshot.document,
        floorId: snapshot.floorId,
      };
      select(next.selection);
      return;
    }
    const floor = staged.floorId!;
    const projection = projectDocument(staged.document, options.entityRegistry);
    options.onProject?.();
    const list = projection.floors.get(floor);
    if (!list) throw new VenueError("UNKNOWN_FLOOR", "未知楼层");
    const reset =
      !snapshot ||
      snapshot.draftId !== next.draftId ||
      snapshot.document.id !== staged.document.id ||
      snapshot.floorId !== floor ||
      scale !== projection.scale;
    cancel();
    renderedSpatialKey = "";
    snapshot = { ...next, ...staged };
    scale = projection.scale;
    shapes = list;
    overview.invalidate();
    tables =
      list.length >= 300
        ? list.filter(({ b }) => b.kind === "table" || b.kind === "rows")
        : [];
    const locked = new Set(next.locked);
    objects = [];
    byId.clear();
    projected.clear();
    previous.clear();
    compactShapes = undefined;
    for (const { b, w, h, cy } of list)
      if (
        (b.kind === "rows" || b.kind === "table" || isObjectLikeKind(b.kind)) &&
        b.pickable !== false
      ) {
        const o = {
          id: b.id,
          x: b.x,
          y: b.y,
          rotation: b.rotation,
          w,
          h,
          cy,
          locked: locked.has(b.id),
        };
        objects.push(o);
        byId.set(o.id, o);
        projected.set(o.id, b);
      }
    references = hud
      ? list
          .filter((o) => o.b.kind === "boundary")
          .map(({ b, w, h, cy }) => ({
            id: b.id,
            x: b.x,
            y: b.y,
            rotation: b.rotation,
            w,
            h,
            cy,
          }))
      : [];
    // The native room is not a selectable entity. Use the same rectangle as
    // fit and rendering for drafting guides, without adding a document ID.
    const room = visibleRoom();
    if (hud && room) {
      references.push({
        id: "",
        x: room.x + room.w / 2,
        y: room.y + room.h / 2,
        w: room.w,
        h: room.h,
        cy: 0,
        rotation: 0,
      });
    }
    markers.rebuild(snapshot.document);
    select(next.selection);
    if (reset) fit();
  }
  function point(e: MouseEvent) {
    const p = view.local(canvas.getBoundingClientRect(), e.clientX, e.clientY);
    return view.toWorld(p.x, p.y);
  }
  // The initial observer notification must not cancel a gesture or refit a zoomed view.
  const observer = new ResizeObserver(() => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    if (
      events.signal.aborted ||
      (app.screen.width === w && app.screen.height === h)
    )
      return;
    const prevScale = view.scale.x;
    const prevCenter = view.center;
    if (!ready || shouldRefitOnResize(prevScale, baseScale)) {
      fit();
      return;
    }
    cancel();
    app.renderer.resize(w, h);
    view.resize(w, h);
    view.setZoom(prevScale, false);
    view.moveCenter(prevCenter.x, prevCenter.y);
    draw();
  });
  const markers = createObjectMarkers(options.markers);
  function activeFloorId() {
    return snapshot.floorId ?? snapshot.document.floors[0]?.id ?? "";
  }
  function requireActive() {
    if (events.signal.aborted) throw new VenueError("DISPOSED", "场景已释放");
  }
  let unsubscribe: (() => void) | undefined;
  function destroy() {
    unsubscribe?.();
    if (events.signal.aborted) return;
    events.abort();
    observer.disconnect();
    cancel();
    toolsPort.destroy();
    queue.destroy();
    layers.destroy();
    hud?.destroy();
    overview.destroy();
    layer.clear();
    ghosts.clear();
    markers.clear();
    app.destroy(true, { children: true });
  }
  try {
    host.appendChild(canvas);
    update(initial);
    unsubscribe = options.entityRegistry?.subscribe(() =>
      update(snapshot, true),
    );
    ready = true;
    observer.observe(host);
  } catch (e) {
    destroy();
    throw e;
  }
  function metres(e: MouseEvent) {
    const p = point(e);
    return { x: p.x * scale, y: p.y * scale };
  }
  const { beginSpace, moveSpace, endSpace } = createObjectSpaceController({
    getTools: () => options.tools?.(),
    getObjects: () => objects,
    getReferences: () => references,
    getScale: () => scale,
    getZoom: () => view.scale.x,
    getMarks: () => marks,
    setMarks: (next) => {
      marks = next;
    },
    getSpace: () => space,
    setSpace: (next) => {
      space = next;
    },
    getDraftMeta: () => ({
      draftId: snapshot.draftId,
      revision: snapshot.revision,
    }),
    isEnabled: () => options.enabled(),
    isSnap: () => options.snap(),
    metres,
    draw,
    cancel,
    onDraft: options.draft,
  });
  bindObjectKeyboard({
    canvas,
    config,
    hud: !!hud,
    scale,
    isBusy: () => toolsPort.api.busy,
    isEnabled: () => options.enabled(),
    getTools: () => options.tools?.(),
    getSelection: () => selection,
    isLocked: (id) => !!byId.get(id)?.locked,
    getDraftMeta: () => ({
      draftId: snapshot.draftId,
      revision: snapshot.revision,
    }),
    getHold: () => hold,
    setHold: (next) => {
      hold = next;
    },
    hasActivePointer: () => !!(session || pan || space),
    hasSpace: () => !!space,
    hasRectMark: () => !!marks.rect,
    setNudgePreview: (ids, dxMeters, dzMeters, nextMarks) => {
      preview = {
        ids,
        guides: [],
        marquee: undefined,
        blocked: false,
        change: {
          ids,
          delta: { x: dxMeters / scale, y: dzMeters / scale },
          degrees: 0,
        },
      };
      marks = nextMarks;
    },
    formatNudgeHint: (stepM, ticks) =>
      options.labels?.nudgeHint
        ? options.labels.nudgeHint(stepM, ticks)
        : "微调 " + stepM + " m × " + ticks + " · 松键保存 / Esc 取消",
    cancel,
    commit: options.commit,
    draw,
  });
  bindObjectCanvasEvents({
    canvas,
    config,
    isBusy: () => toolsPort.api.busy,
    getToolsPointer: () => toolsPort.pointer,
    downTool: (e) => toolsPort.down(e),
    routeTool: (e, end) => toolsPort.route(e, end),
    getSession: () => session,
    startGesture(e) {
      const gesture = objectGesture(
        objects,
        selection,
        point(e),
        view.scale.x,
        e.shiftKey || e.ctrlKey || e.metaKey,
        references,
      );
      session = { pointer: e.pointerId, gesture };
      preview = gesture(point(e));
      draw();
    },
    moveGesture(e) {
      if (!session) return;
      preview = session.gesture(
        point(e),
        options.snap() && !e.altKey,
        e.shiftKey,
      );
      draw();
    },
    getPanPointer: () => pan?.pointer,
    startPan(e) {
      const p = view.local(
        canvas.getBoundingClientRect(),
        e.clientX,
        e.clientY,
      );
      pan = { pointer: e.pointerId, x: view.x - p.x, y: view.y - p.y };
    },
    movePan(e) {
      if (!pan) return;
      const p = view.local(
        canvas.getBoundingClientRect(),
        e.clientX,
        e.clientY,
      );
      view.position.set(pan.x + p.x, pan.y + p.y);
      draw();
    },
    getSpace: () => space,
    beginSpace,
    moveSpace,
    hasHud: () => !!hud,
    hasHold: () => !!hold,
    getScale: () => scale,
    getZoom: () => view.scale.x,
    getViewPos: () => ({ x: view.x, y: view.y }),
    setZoomAndPos: (zoom, x, y) => {
      view.setZoom(zoom, false);
      view.position.set(x, y);
    },
    getDraftMeta: () => ({
      draftId: snapshot.draftId,
      revision: snapshot.revision,
    }),
    isEnabled: () => options.enabled(),
    isSnap: () => options.snap(),
    point,
    endSpace,
    select,
    onSelect: options.select,
    onCommit: options.commit,
    cancel,
    onEscapeIdle() {
      if (
        options.clearSelectionOnEscape &&
        selection.length > 0 &&
        options.enabled()
      ) {
        options.select([]);
      }
    },
    draw,
  });
  const viewport = createObjectEditorViewport({
    view,
    getScreenSize: () => ({
      width: app.screen.width,
      height: app.screen.height,
    }),
    getMetersPerUnit: () => scale,
    getEntityBounds(entityId) {
      const shape = shapes.find((s) => s.b.id === entityId);
      if (!shape) return undefined;
      const b = selectionBounds([shape]);
      if (
        !Number.isFinite(b.x[0]) ||
        !Number.isFinite(b.x[1]) ||
        !Number.isFinite(b.y[0]) ||
        !Number.isFinite(b.y[1])
      ) {
        return undefined;
      }
      return {
        minX: b.x[0] * scale,
        maxX: b.x[1] * scale,
        minZ: b.y[0] * scale,
        maxZ: b.y[1] * scale,
      };
    },
    requireActive,
    cancel,
    draw,
  });
  return {
    ...layers.api,
    update,
    select,
    fit,
    focusBounds: viewport.focusBounds,
    focusEntity: viewport.focusEntity,
    scale: viewport.scale,
    getViewport: viewport.getViewport,
    setViewport: viewport.setViewport,
    cancel,
    destroy,
    toolkit: toolsPort.api,
    textureBudget: () => cacheUsage(limits, overview, layer),
    trimCaches() {
      if (events.signal.aborted) return;
      layer.release();
      overview.release();
      draw();
    },
    /**
     * 通用只读幽灵轮廓（米制）。传 `[]` 清空；不修改 snapshot、不进入命令历史。
     * 注意：`shape.floorId` 与当前楼层不匹配时会被静默跳过（不抛错）。
     */
    setPreviewShapes(items: readonly ObjectPreviewShape[]) {
      requireActive();
      ghosts.set(items);
      draw();
    },
    /**
     * 全量替换标记；整批校验失败时保持原状并抛出 `VenueError`。
     * 注意：`point.floorId` 必须存在于 `doc.floors` 中，否则抛出 `INVALID_ARGUMENT`。
     */
    setMarkers(items: readonly VenueMarker[]) {
      requireActive();
      markers.set(snapshot.document, items);
      draw();
    },
    /**
     * 增量更新标记；值为 `null` 表示删除。
     * 注意：`point.floorId` 必须存在于 `doc.floors` 中，否则抛出 `INVALID_ARGUMENT`。
     */
    patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>) {
      requireActive();
      markers.patch(snapshot.document, changes);
      draw();
    },
    /** 当前楼层、当前视口下的标记屏幕坐标（CSS 像素），供宿主渲染冲突标记或标签。 */
    projectMarkers(): ProjectedMarker[] {
      requireActive();
      return markers.project({
        floorId: activeFloorId(),
        width: app.screen.width,
        height: app.screen.height,
        scale: view.scale.x,
        originX: view.x,
        originY: view.y,
      });
    },
    screenPoint(x: number, z: number) {
      return {
        x: view.x + (x / scale) * view.scale.x,
        y: view.y + (z / scale) * view.scale.y,
      };
    },
  };
}
