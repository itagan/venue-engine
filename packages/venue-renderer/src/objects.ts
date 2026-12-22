import { createEditorTools } from "./editor-tools";
export type { EditorTool, ToolPoint } from "./editor-tools";
import {
  cacheLimits,
  cacheUsage,
  resolveRenderResolution,
  type CacheBudget,
} from "./cache-budget";
export type { CacheBudget } from "./cache-budget";
import { editorFrames } from "./editor-frame";
import { Application, Container, Graphics } from "pixi.js";
import { CameraContainer } from "./camera";
import type { VenueDocument } from "@itagan/venue-model";
import {
  validateVenueDocument,
  isObjectLikeKind,
  VenueError,
} from "@itagan/venue-model/viewer";
import {
  objectGesture,
  align,
  bounds,
  featureAt,
  constrainFeature,
  drawFeature,
  type SpaceItem,
  type EditObject,
} from "@itagan/venue-interaction";
import { bindObjectKeyboard } from "./objects-keyboard";
import {
  draftingLayer,
  type DraftingTheme,
  type DraftTools,
  type DraftEvent,
  type Markup,
} from "./drafting";
export type { DraftTools, DraftEvent, DraftingTheme } from "./drafting";
import { drawBlockSelection, type EditorHandleTheme } from "./editor-handles";
export type { EditorHandleTheme } from "./editor-handles";
import { drawObjectSelectionOverlay } from "./object-overlay";
import { drawDocumentSpatialLayers } from "./spatial-layer";
import type {
  EntityRenderContext,
  ViewerRenderHooks,
  ViewerTheme,
} from "./theme";
export type { EntityRenderContext, ViewerRenderHooks };
import { type Point } from "@itagan/venue-geometry";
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
import {
  createMarkerStore,
  type MarkerOptions,
  type ProjectedMarker,
  type VenueMarker,
} from "@itagan/venue-model/markers";
export type { MarkerOptions, ProjectedMarker, VenueMarker };

export type ObjectSnapshot = {
  document: VenueDocument;
  /** 同文档同修订必须保证几何、标签和展示配置不变。 */
  geometryRevision?: number;
  draftId: string;
  revision: number;
  selection: readonly string[];
  locked: readonly string[];
  floorId?: string;
};
export type ObjectIntent = {
  draftId: string;
  revision: number;
  ids: string[];
  dx: number;
  dz: number;
  degrees: number;
};
type Options = {
  cacheBudget?: CacheBudget;
  /** Optional device pixel ratio cap (1–4). Defaults to 2. */
  maxResolution?: number;
  tools?: () => DraftTools;
  draft?: (event: DraftEvent) => void;
  select: (ids: string[]) => void;
  commit: (intent: ObjectIntent) => void;
  /** CPU time through Pixi command submission, not GPU presentation. */
  onProject?: () => void;
  onRender?: (durationMs: number, dragging: boolean) => void;
  enabled: () => boolean;
  snap: () => boolean;
  /** 可覆盖的无障碍标签与键盘微调提示文案 */
  labels?: {
    canvasAriaLabel?: string;
    nudgeHint?: (stepM: number, ticks: number) => string;
  };
  /** 可覆盖编辑手柄与辅助标尺配色 */
  theme?: EditorHandleTheme &
    DraftingTheme &
    Pick<ViewerTheme, "room" | "features">;
  /** 只读绘制 `doc.room` 房间边界层（默认 true，不可拾取） */
  showRoom?: boolean;
  /** 只读绘制 `doc.features` 空间要素层（默认 true，不可拾取） */
  showFeatures?: boolean;
  /**
   * 自定义实体绘制钩子，与 `createPixiViewer` / `createSceneViewer` 的
   * `ViewerRenderHooks["drawEntity"]` 完全同构。返回 `true` 接管绘制，
   * 返回 `false`/`void` 回退默认绘制。
   */
  renderHooks?: Pick<ViewerRenderHooks, "drawEntity">;
  /** `projectMarkers()` 的避让/间距/样式配置，语义同 `createSceneViewer`。 */
  markers?: MarkerOptions;
};
type Gesture = ReturnType<typeof objectGesture>;

/** Only projected shapes are mutable. Replacing a snapshot aborts any pending edit. */
export async function mountObjectEditor(
  host: HTMLElement,
  initial: ObjectSnapshot,
  options: Options,
) {
  const limits = cacheLimits(false, options.cacheBudget);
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
  const roomLayer = view.addChild(new Graphics());
  roomLayer.eventMode = "none";
  const featuresLayer = view.addChild(new Graphics());
  featuresLayer.eventMode = "none";
  let renderedSpatialKey = "";
  const layer = createLayer(
    view.addChild(new Container()),
    undefined,
    false,
    options.theme
      ? (g, o, w, h, cy) => drawBlockSelection(g, o, w, h, cy, options.theme)
      : drawBlockSelection,
    limits.rowBytes,
  );
  const overview = createOverview(Math.sqrt(limits.overviewBytes / 4));
  view.addChild(overview.sprite);
  // Read-only ghosts sit above entities and below selection handles.
  const previewLayer = view.addChild(new Graphics());
  const ghosts = createObjectPreview(previewLayer);
  const overlay = view.addChild(new Graphics());
  const hud = options.tools
    ? draftingLayer(canvas, options.labels?.canvasAriaLabel, options.theme)
    : undefined;
  if (hud) app.stage.addChild(hud.sprite);
  let marks: Markup = {},
    references: EditObject[] = [];
  let space:
    | {
        pointer: number;
        start: Point;
        item?: SpaceItem;
        tools: DraftTools;
        targets: ReturnType<typeof bounds>[];
      }
    | undefined;
  let hold: { key: string; fast: boolean; ticks: number } | undefined;
  const events = new AbortController(),
    config = { signal: events.signal };
  let snapshot: ObjectSnapshot, shapes: DrawShape[];
  let objects: EditObject[] = [],
    scale = 1,
    selection: string[] = [];
  const byId = new Map<string, EditObject>();
  let session: { pointer: number; gesture: Gesture } | undefined;
  let pan: { pointer: number; x: number; y: number } | undefined;
  let preview: ReturnType<Gesture> | undefined;
  let tables: DrawShape[] = [];
  const projected = new Map<string, DrawShape["b"]>();
  let previous = new Set<string>();
  let compactShapes: DrawShape[] | undefined;
  // Restore objects that just left the preview. Uninvolved geometry stays untouched.
  function updatePreview(
    moved: Set<string>,
    change: ReturnType<Gesture>["change"],
  ) {
    let membershipChanged = moved.size !== previous.size;
    for (const id of previous) {
      if (moved.has(id)) continue;
      membershipChanged = true;
      const b = projected.get(id)!,
        base = byId.get(id)!;
      b.x = base.x;
      b.y = base.y;
      b.rotation = base.rotation;
    }
    if (change)
      for (const id of moved) {
        const b = projected.get(id)!,
          base = byId.get(id)!;
        b.x = base.x + change.delta.x;
        b.y = base.y + change.delta.y;
        b.rotation = base.rotation + change.degrees;
      }
    if (membershipChanged) compactShapes = undefined;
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
      options.renderHooks,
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
    app.render();
    options.onRender?.(performance.now() - start, !!change);
  }
  const queue = editorFrames(paint, cancel);
  function draw() {
    queue.request();
  }
  const toolsPort = createEditorTools({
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
  function fit() {
    cancel();
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    if (app.screen.width !== width || app.screen.height !== height)
      app.renderer.resize(width, height);
    view.resize(app.screen.width, app.screen.height);
    fitScene(app, view, shapes);
  }
  function select(ids: readonly string[]) {
    if (hold || session || space) cancel();
    selection = ids.filter((id) => byId.has(id));
    draw();
  }
  function update(next: ObjectSnapshot) {
    const floor = next.floorId ?? next.document.floors[0]?.id;
    if (
      snapshot &&
      next.draftId === snapshot.draftId &&
      next.document.id === snapshot.document.id &&
      floor === (snapshot.floorId ?? snapshot.document.floors[0]?.id) &&
      (next.geometryRevision === undefined
        ? next.document === snapshot.document &&
          snapshot.revision === next.revision
        : next.geometryRevision === snapshot.geometryRevision)
    ) {
      cancel();
      const locked = new Set(next.locked);
      for (const o of objects) o.locked = locked.has(o.id);
      snapshot = next;
      select(next.selection);
      return;
    }
    const projection = projectDocumentChecked(next.document);
    options.onProject?.();
    const list = projection.floors.get(floor);
    if (!list) throw new VenueError("UNKNOWN_FLOOR", "未知楼层");
    const reset =
      !snapshot ||
      snapshot.draftId !== next.draftId ||
      snapshot.floorId !== next.floorId ||
      scale !== projection.scale;
    cancel();
    renderedSpatialKey = "";
    snapshot = next;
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
    rebuildMarkers();
    select(next.selection);
    if (reset) fit();
  }
  function projectDocumentChecked(doc: VenueDocument) {
    const error = validateVenueDocument(doc);
    if (error) throw new VenueError("INVALID_DOCUMENT", error);
    return projectDocument(doc);
  }
  function point(e: MouseEvent) {
    const p = view.local(canvas.getBoundingClientRect(), e.clientX, e.clientY);
    return view.toWorld(p.x, p.y);
  }
  // The initial observer notification must not cancel a gesture or refit a zoomed view.
  const observer = new ResizeObserver(() => {
    if (
      !events.signal.aborted &&
      (app.screen.width !== Math.max(1, host.clientWidth) ||
        app.screen.height !== Math.max(1, host.clientHeight))
    )
      fit();
  });
  // Sparse annotations: independent ID space, never touches snapshot or history.
  let markerStore: ReturnType<typeof createMarkerStore> | undefined;
  const markerItems = new Map<string, VenueMarker>();
  let measureContext: CanvasRenderingContext2D | null | undefined;
  function activeFloorId() {
    return snapshot.floorId ?? snapshot.document.floors[0]?.id ?? "";
  }
  function measureLabel(label: string) {
    measureContext ??= document.createElement("canvas").getContext("2d");
    if (!measureContext) return label.length * 12;
    measureContext.font = "600 12px system-ui, sans-serif";
    return measureContext.measureText(label).width;
  }
  function buildMarkerStore(doc: VenueDocument) {
    let seats: Map<string, VenueDocument["seats"][number]> | undefined;
    return createMarkerStore(doc, (id) => {
      seats ??= new Map(doc.seats.map((s) => [s.id, s]));
      return seats.get(id);
    });
  }
  // A new document may drop anchors. Keep only markers that still resolve.
  function rebuildMarkers() {
    if (!markerItems.size) {
      markerStore?.clear();
      markerStore = undefined;
      return;
    }
    const next = buildMarkerStore(snapshot.document);
    for (const [id, m] of [...markerItems]) {
      try {
        next.update([[id, m]]);
      } catch {
        markerItems.delete(id);
      }
    }
    markerStore?.clear();
    markerStore = next;
  }
  function requireActive() {
    if (events.signal.aborted) throw new VenueError("DISPOSED", "场景已释放");
  }
  function destroy() {
    if (events.signal.aborted) return;
    events.abort();
    observer.disconnect();
    cancel();
    toolsPort.destroy();
    queue.destroy();
    hud?.destroy();
    overview.destroy();
    layer.clear();
    ghosts.clear();
    markerStore?.clear();
    markerStore = undefined;
    markerItems.clear();
    app.destroy(true, { children: true });
  }
  try {
    host.appendChild(canvas);
    update(initial);
    observer.observe(host);
  } catch (e) {
    destroy();
    throw e;
  }
  function metres(e: MouseEvent) {
    const p = point(e);
    return { x: p.x * scale, y: p.y * scale };
  }
  function target(o: EditObject) {
    return bounds([{ b: o, w: o.w, h: o.h, cy: o.cy ?? 0 }]);
  }
  function beginSpace(e: PointerEvent) {
    const tools = options.tools?.();
    if (!tools) return false;
    const start = metres(e);
    if (tools.measure) {
      const prev = marks.line;
      marks = {
        line:
          prev && !prev.fixed
            ? { a: prev.a, b: start, fixed: true }
            : { a: start, b: start, fixed: false },
      };
      draw();
      return true;
    }
    const item =
      !tools.locked && !tools.preset && !tools.draw
        ? featureAt(tools.features, start, (5 * scale) / view.scale.x)
        : undefined;
    if (!item && !tools.draw && !tools.preset) return false;
    space = {
      pointer: e.pointerId,
      start,
      item,
      tools,
      targets: item
        ? [...objects, ...references]
            .filter((o) => o.id !== item.id)
            .map(target)
        : [],
    };
    moveSpace(e);
    return true;
  }
  function moveSpace(e: PointerEvent) {
    const p = metres(e),
      tools = space?.tools ?? options.tools?.();
    if (!tools) return;
    if (tools.measure && marks.line && !marks.line.fixed) marks.line.b = p;
    else if (tools.preset)
      marks = {
        rect: constrainFeature(tools.room, { ...tools.preset, x: p.x, z: p.y }),
      };
    else if (space) {
      const { start, item, targets } = space;
      if (tools.draw) marks = { rect: drawFeature(tools.room, start, p) };
      else if (item) {
        marks = {};
        const delta = {
          x: (p.x - start.x) / scale,
          y: (p.y - start.y) / scale,
        };
        if (Math.hypot(delta.x, delta.y) * view.scale.x >= 4) {
          const origin = {
            ...item,
            x: item.x / scale,
            y: item.z / scale,
            w: item.width / scale,
            h: item.depth / scale,
            rotation: 0,
          };
          if (options.snap() && !e.altKey)
            marks.guides = align(
              target(origin),
              targets,
              delta,
              6 / view.scale.x,
            ).guides;
          const x = item.x + delta.x * scale,
            z = item.z + delta.y * scale;
          marks.rect = constrainFeature(tools.room, { ...item, x, z });
          if (
            marks.rect &&
            Math.hypot(marks.rect.x - x, marks.rect.z - z) > 0.001
          )
            marks.guides = [];
        }
      }
    } else return;
    draw();
  }
  function endSpace(e: PointerEvent) {
    if (!space) return;
    moveSpace(e);
    const { item, tools } = space,
      { rect } = marks;
    const { draftId, revision } = snapshot;
    cancel();
    if (!options.enabled()) return;
    if (item) {
      if (rect && (rect.x !== item.x || rect.z !== item.z))
        options.draft?.({ draftId, revision, type: "move", id: item.id, rect });
      else options.draft?.({ draftId, revision, type: "select", id: item.id });
    } else if (rect)
      options.draft?.({
        draftId,
        revision,
        type: tools.draw ? "draw" : "place",
        rect,
      });
  }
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
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (toolsPort.api.busy || session || pan || space || hold) {
        cancel();
        return;
      }
      if (e.button === 1) {
        e.preventDefault();
        if (e.isTrusted) canvas.setPointerCapture(e.pointerId);
        const p = view.local(
          canvas.getBoundingClientRect(),
          e.clientX,
          e.clientY,
        );
        pan = {
          pointer: e.pointerId,
          x: view.x - p.x,
          y: view.y - p.y,
        };
        return;
      }
      if (!e.isPrimary || e.button !== 0 || !options.enabled()) return;
      canvas.focus({ preventScroll: true });
      if (e.isTrusted) canvas.setPointerCapture(e.pointerId);
      if (toolsPort.down(e)) return;
      if (beginSpace(e)) return;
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
    config,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (toolsPort.route(e)) return;
      if (pan?.pointer === e.pointerId) {
        const p = view.local(
          canvas.getBoundingClientRect(),
          e.clientX,
          e.clientY,
        );
        view.position.set(pan.x + p.x, pan.y + p.y);
        draw();
        return;
      }
      if (
        hud &&
        !session &&
        !hold &&
        options.enabled() &&
        (!space || space.pointer === e.pointerId)
      ) {
        moveSpace(e);
        return;
      }
      if (session?.pointer !== e.pointerId) return;
      preview = session.gesture(
        point(e),
        options.snap() && !e.altKey,
        e.shiftKey,
      );
      draw();
    },
    config,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (toolsPort.route(e, true)) return;
      if (pan?.pointer === e.pointerId) {
        cancel();
        return;
      }
      if (space?.pointer === e.pointerId) {
        endSpace(e);
        return;
      }
      if (session?.pointer !== e.pointerId) return;
      const { ids, change } = session.gesture(
        point(e),
        options.snap() && !e.altKey,
        e.shiftKey,
      );
      const { draftId, revision } = snapshot;
      cancel();
      if (!options.enabled()) return;
      select(ids);
      options.select([...ids]);
      if (change)
        options.commit({
          draftId,
          revision,
          ids: change.ids,
          dx: change.delta.x * scale,
          dz: change.delta.y * scale,
          degrees: change.degrees,
        });
    },
    config,
  );
  for (const name of ["lostpointercapture", "pointercancel"] as const)
    canvas.addEventListener(
      name,
      (e) => {
        if (
          toolsPort.pointer === e.pointerId ||
          session?.pointer === e.pointerId ||
          pan?.pointer === e.pointerId ||
          space?.pointer === e.pointerId
        )
          cancel();
      },
      config,
    );
  window.addEventListener("blur", cancel, config);
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") cancel();
    },
    config,
  );
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (toolsPort.api.busy || session || pan || space || hold) return;
      const anchor = point(e),
        old = view.scale.x;
      const next = Math.max(
        0.005,
        Math.min(10, old * Math.exp(-e.deltaY * 0.0015)),
      );
      view.setZoom(next, false);
      view.position.set(
        view.x + anchor.x * (old - next),
        view.y + anchor.y * (old - next),
      );
      draw();
    },
    { ...config, passive: false },
  );
  return {
    update,
    select,
    fit,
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
    /** 通用只读幽灵轮廓（米制）。传 `[]` 清空；不修改 snapshot、不进入命令历史。 */
    setPreviewShapes(items: readonly ObjectPreviewShape[]) {
      requireActive();
      ghosts.set(items);
      draw();
    },
    /** 全量替换标记；整批校验失败时保持原状并抛出 `VenueError`。 */
    setMarkers(items: readonly VenueMarker[]) {
      requireActive();
      const batch = Array.from(items, (m) => [m?.id, m] as const);
      const store = markerStore ?? buildMarkerStore(snapshot.document);
      store.update(batch, true);
      markerStore = store;
      markerItems.clear();
      for (const [id, m] of batch) markerItems.set(id, m);
      draw();
    },
    /** 增量更新标记；值为 `null` 表示删除。 */
    patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>) {
      requireActive();
      const batch = Array.from(changes);
      const store = markerStore ?? buildMarkerStore(snapshot.document);
      store.update(batch);
      markerStore = store;
      for (const [id, m] of batch)
        if (m === null) markerItems.delete(id);
        else markerItems.set(id, m);
      if (!markerItems.size) {
        store.clear();
        markerStore = undefined;
      }
      draw();
    },
    /** 当前楼层、当前视口下的标记屏幕坐标（CSS 像素），供宿主渲染冲突标记或标签。 */
    projectMarkers(): ProjectedMarker[] {
      requireActive();
      if (!markerStore) return [];
      return markerStore
        .project(
          {
            floorId: activeFloorId(),
            width: app.screen.width,
            height: app.screen.height,
            scale: view.scale.x,
            originX: view.x,
            originY: view.y,
          },
          options.markers ?? {},
          measureLabel,
        )
        .map((p) => ({ ...p }));
    },
    screenPoint(x: number, z: number) {
      return {
        x: view.x + (x / scale) * view.scale.x,
        y: view.y + (z / scale) * view.scale.y,
      };
    },
  };
}
