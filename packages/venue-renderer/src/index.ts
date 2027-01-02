import { drawSpatialFeatures } from "./spatial-layer";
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
import { bindPointers } from "./pointers";
import { createLayer, fitScene } from "./layer";
import { Application, Container, Graphics, Text } from "pixi.js";
import { CameraContainer } from "./camera";
import { geometry, ovalRow, world, focusViewport } from "@itagan/venue-model";
import { VenueError } from "@itagan/venue-model/viewer";
import {
  sameRing,
  selectionBounds as groupBounds,
  createInteraction,
  box,
  type Editor,
  type PointerInput,
} from "@itagan/venue-core";
import { drawFan } from "./fan";
import { seatPath, paintShape } from "./render";
import { drawBlockSelection } from "./editor-handles";
import { createOverview } from "./overview";
import type {
  EntityRenderContext,
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerRenderHooks,
  ViewerTheme,
} from "./theme";
import { createSceneLayers, type LayerVisibility } from "./viewer-layers";
import { mergeViewerTheme } from "./theme";
export type { EntityRenderContext, ViewerRenderHooks };

export function createScene(
  ed: Editor,
  options?: {
    cacheBudget?: CacheBudget;
    /** Optional device pixel ratio cap (1–4). Defaults to 2. */
    maxResolution?: number;
    snapping?: import("@itagan/venue-core").InteractionPort["snapping"];
    theme?: ViewerTheme;
    labels?: ViewerLabels;
    formatText?: import("./text").TextFormatter;
    /** 相机缩放范围与滚轮/捏合/平移开关 */
    camera?: ViewerCameraOptions;
    /** LOD 切换阈值 */
    lod?: Omit<
      ViewerLodOptions,
      | "seatLabelPitch"
      | "seatLabelPolicy"
      | "hideSeatLabelsDuring"
      | "deferDetailDuringTransition"
    >;
    /** 手势点击容差配置 */
    gesture?: ViewerGestureOptions;
    /** 图层显隐配置（支持 features / overlays） */
    layers?: LayerVisibility;
    /** 与 Viewer 共享绘制钩子。选中、超预算和复杂排使用矢量路径。 */
    renderHooks?: ViewerRenderHooks;
    onError?: (error: unknown) => void;
  },
) {
  const { ref } = ed.state;
  let host: HTMLElement | undefined;
  const camera = ref({ x: 0, y: 0, scale: 1, width: 0, height: 0 });
  const measureText = new Text({
    text: "",
    style: { fontSize: 13, fontWeight: "600", fill: "#fff" },
  });
  measureText.anchor.set(0.5);
  measureText.visible = false;
  const zoom = ref(100),
    ready = ref(false);
  let initialized = false;
  let view: CameraContainer,
    app: Application,
    base = 1,
    closed = false,
    observer: ResizeObserver,
    detail = false;
  const { shapes, preview, chosen, plan } = ed;
  const features = new Graphics();
  features.eventMode = "none";
  features.visible = false;
  let featureKey = "";
  const layer = new Container(),
    overlay = new Graphics();

  const showRowLabels = options?.lod?.showRowLabels ?? true;
  const lodOverviewMinSeats = options?.lod?.overviewMinSeats ?? 2000;
  const lodOverviewMaxScale = options?.lod?.overviewMaxScale ?? 0.42;
  const lodDetailLabelMinScale = options?.lod?.detailLabelMinScale ?? 1.65;

  const limits = cacheLimits(false, options?.cacheBudget);
  const painted = createLayer(
    layer,
    undefined,
    false,
    drawBlockSelection,
    limits.rowBytes,
    showRowLabels,
    options?.formatText,
    options?.onError,
  );
  const text = painted.bindText(
    () =>
      view
        ? {
            floor: ed.area.value.id,
            x: view.x,
            y: view.y,
            scale: view.scale.x,
            width: app.screen.width,
            height: app.screen.height,
          }
        : undefined,
    redraw,
    options?.onError ?? (() => {}),
  );
  const overview = createOverview(Math.sqrt(limits.overviewBytes / 4));
  let theme = mergeViewerTheme(undefined, options?.theme);
  let themeVersion = 0;
  let overviewVersion = 0;
  let overviewDirty = true;
  let draftNode: Container | undefined;

  const input = createInteraction(ed, {
    snapping: options?.snapping,
    worldAt: position,
    screenAt: (x, y) => view.toScreen(x, y),
    origin: () => ({ x: view.x, y: view.y }),
    scale: () => view.scale.x,
    pan: (x, y) => {
      view.position.set(x, y);
      sync();
    },
    capture() {
      view.plugins.pause("wheel");
    },
    release() {
      view.plugins.resume("wheel");
    },
    hint(title, cursor) {
      app.canvas.title = title;
      app.canvas.style.cursor = cursor;
    },
    redraw,
  });
  const {
    down,
    move,
    end,
    cancel: cancelTool,
    clearHover,
    clearPolygon,
    space,
    tooltip,
    corners,
    polygonKey,
    finishPolygon,
    distances,
    brushing,
    touched,
    guides,
  } = input;
  const toolsPort = createEditorTools({
    onError: options?.onError,
    native: () => ed.tool.value,
    redraw,
    project(e) {
      const p = position(e),
        m = plan.value.metersPerUnit;
      return { x: p.x * m, y: p.y * m, metersPerPixel: m / view.scale.x };
    },
    cancel() {
      cancel();
      clearPolygon();
      clearHover();
    },
  });
  let pointers: ReturnType<typeof bindPointers> | undefined;
  function cancel() {
    toolsPort.cancel();
    pointers?.cancel();
    cancelTool();
  }
  const stop = [
    ed.on("toolChange", toolsPort.api.sync),
    ed.on("change", (change) => {
      featureKey = "";
      overviewDirty = true;
      if (change?.source !== "preview") {
        input.clearMeasure();
        clearHover();
      }
      redraw();
    }),
    ed.on("selectionChange", redraw),
    ed.on("areaChange", () => {
      overviewDirty = true;
      cancel();
      fit();
    }),
  ];
  // Reuse unchanged Pixi objects while moving blocks and drawing a marquee.
  function draw() {
    if (!ready.value) return;
    const { hovered, cursor, drag, draft } = input;
    const px = 1 / view.scale.x;
    const dot = (
      x: number,
      y: number,
      r: number,
      fill: string,
      stroke: string,
      w: number,
    ) =>
      overlay
        .circle(x, y, r * px)
        .fill(fill)
        .stroke({ color: stroke, width: w * px });
    overlay.clear();
    const line = input.measurement.value;
    measureText.visible = !!line;
    if (line) {
      const { from, to, meters } = line;
      const x = (from.x + to.x) / 2,
        y = (from.y + to.y) / 2 - 19 * px;
      overlay
        .moveTo(from.x, from.y)
        .lineTo(to.x, to.y)
        .stroke({ color: "#fff", width: 4 * px });
      overlay
        .moveTo(from.x, from.y)
        .lineTo(to.x, to.y)
        .stroke({ color: "#1266b1", width: 2 * px });
      for (const pt of [from, to]) dot(pt.x, pt.y, 4, "#fff", "#1266b1", 2);
      measureText.text = meters.toFixed(3) + " m";
      measureText.scale.set(px);
      measureText.position.set(x, y);
      const w = measureText.width + 18 * px;
      overlay
        .roundRect(x - w / 2, y - 12 * px, w, 24 * px, 5 * px)
        .fill("#195584");
    }
    const ink = plan.value.bands.find((b) => b.id === ed.band.value)?.color;
    for (const { x, y, angle } of touched.values())
      seatPath(overlay, x, y, angle)
        .fill({ color: ink, alpha: hovered ? 0.4 : 1 })
        .stroke({
          color: hovered ? "#162e38" : "#123c39",
          width: (hovered ? 2 : 1) * px,
        });
    for (const { from, to, gap, seam } of guides.value) {
      if (seam) {
        overlay
          .moveTo(from.x, from.y)
          .lineTo(to.x, to.y)
          .stroke({ color: "#e57317", width: 3 * px });
        for (const v of [from, to]) dot(v.x, v.y, 5, "white", "#e57317", 2);
        continue;
      }
      const color = gap ? "#ad5712" : "#3475df",
        tick = 4 * px;
      overlay.moveTo(from.x, from.y).lineTo(to.x, to.y);
      if (gap)
        for (const p of [from, to]) {
          const u = from.x === to.x ? tick : 0,
            v = u ? 0 : tick;
          overlay.moveTo(p.x - u, p.y - v).lineTo(p.x + u, p.y + v);
        }
      overlay.stroke({ color, width: 1.3 * px });
    }

    draftNode?.destroy({ children: true });
    draftNode = undefined;
    const vertices = corners.value;
    if (vertices.length) {
      const line = cursor ? [...vertices, cursor] : vertices;
      if (line.length > 2)
        overlay
          .poly(line.flatMap((p) => [p.x, p.y]))
          .fill({ color: "#168677", alpha: 0.12 });
      overlay.moveTo(vertices[0].x, vertices[0].y);
      for (const p of line.slice(1)) overlay.lineTo(p.x, p.y);
      overlay.stroke({ color: "#08776d", width: 2 * px });
      vertices.forEach((p, i) =>
        dot(p.x, p.y, i ? 4 : 6, i ? "#fff" : "#08776d", "#08776d", 1.5),
      );
    }
    const selection = preview.value ? new Set<string>() : chosen.value;
    for (const { b, geometryLocked } of shapes.value) {
      if (geometryLocked && !preview.value) {
        const x = b.x,
          y = b.y;
        overlay
          .circle(x, y - 4 * px, 4 * px)
          .stroke({ color: "#334155", width: 2 * px })
          .roundRect(x - 6 * px, y - 3 * px, 12 * px, 9 * px, 2 * px)
          .fill("#334155");
        continue;
      }
      if (b.layout === "fan" && selection.has(b.id))
        drawFan(
          overlay,
          b,
          px,
          selection.size === 1 ||
            (ed.ringSelection.value && ed.selected.value[0] === b),
          selection.size > 1,
        );
      if (b.ellipse && selection.has(b.id)) {
        const depth = (b.rows - 1) * b.step;
        const path: number[] = [];
        for (const offset of [-9, depth + 9]) {
          const row = ovalRow(b.ellipse, offset);
          for (let i = 0; i <= 48; i++) {
            const v = row.at(offset < 0 ? i / 48 : 1 - i / 48);
            const p = world(b, { x: b.mirrored ? -v.x : v.x, y: v.y });
            path.push(p.x, p.y);
          }
        }
        overlay.poly(path).stroke({ color: "#08776d", width: 1.6 * px });
        for (const y of [-26 * px, depth + 14 * px]) {
          const p = world(b, { x: 0, y });
          dot(
            p.x,
            p.y,
            6,
            y < 0 ? "white" : "#08776d",
            y < 0 ? "#08776d" : "white",
            2,
          );
        }
      }
    }
    let totalSeats = 0;
    for (const s of shapes.value) totalSeats += s.list.length;
    const useOverview =
      !preview.value &&
      !draft &&
      totalSeats >= lodOverviewMinSeats &&
      view.scale.x < lodOverviewMaxScale;
    if (useOverview) {
      if (limits.releaseInactive && !overview.sprite.visible) painted.release();
      if (overviewDirty) {
        overviewVersion++;
        overview.invalidate();
        overviewDirty = false;
      }
      const vectorBlocks = selection.size
        ? shapes.value.filter(
            (s) =>
              selection.has(s.b.id) ||
              s.list.some((seat) => selection.has(seat.id)),
          )
        : [];
      const vectorIds = new Set(vectorBlocks.map((s) => s.b.id));
      overview.draw(
        shapes.value,
        plan.value.bands,
        vectorIds,
        `ed|${overviewVersion}`,
        theme,
      );
      painted.draw(
        app,
        view,
        vectorBlocks,
        plan.value.bands,
        selection,
        false,
        sameRing,
        true,
        theme,
        options?.labels,
        options?.renderHooks,
        undefined,
        themeVersion,
      );
    } else {
      if (limits.releaseInactive && overview.pixels) overview.release();
      overview.sprite.visible = false;
      painted.draw(
        app,
        view,
        shapes.value,
        plan.value.bands,
        selection,
        detail,
        sameRing,
        false,
        theme,
        options?.labels,
        options?.renderHooks,
        undefined,
        themeVersion,
      );
    }
    if (
      draft &&
      ((draft.kind !== "standing" && draft.kind !== "boundary") ||
        (drag &&
          !corners.value.length &&
          Math.hypot(drag.to.x - drag.from.x, drag.to.y - drag.from.y) *
            view.scale.x >=
            4))
    ) {
      draftNode = layer.addChild(
        paintShape(
          geometry(draft),
          plan.value.bands,
          new Set(),
          false,
          false,
          undefined,
          false,
          undefined,
          theme,
          options?.labels,
          options?.renderHooks,
          undefined,
          showRowLabels,
        ),
      );
      draftNode.alpha = 0.76;
    }
    if (drag?.mode === "box") {
      const { x, y, w, h } = box(drag.from, drag.to);
      overlay
        .rect(x, y, w, h)
        .fill({ color: "#008876", alpha: 0.1 })
        .stroke({ width: 1.5 / view.scale.x, color: "#076e66" });
    }
    if (
      features.renderable &&
      (features.visible || plan.value.features?.length)
    ) {
      const key = ed.area.value.id + "|" + view.scale.x + "|" + themeVersion;
      if (key !== featureKey) {
        drawSpatialFeatures(
          features,
          plan.value.features,
          ed.area.value.id,
          true,
          plan.value.metersPerUnit,
          view.scale.x,
          theme,
        );
        featureKey = key;
      }
    }
    if (features.renderable) {
      const m = plan.value.metersPerUnit;
      for (const p of toolsPort.handles() ?? [])
        dot(p.x / m, p.z / m, 5, "#ffffff", "#08776d", 1.5);
    }
    layers.draw(ed.area.value.id, app.screen);
    app.render();
    text.commit(ed.area.value.id);
  }
  const layers = createSceneLayers(
    {
      features: [features],
      venue: [overview.sprite, layer],
      overlays: [overlay, measureText],
    },
    options?.layers ?? {},
    () => {
      if (ready.value) redraw();
    },
    () => plan.value.metersPerUnit,
    options?.onError,
  );
  const queue = editorFrames(draw, cancel, layers.invalidate);
  function redraw() {
    queue.request();
  }
  function sync() {
    const { width, height } = app.screen;
    redraw();
    camera.value = { x: view.x, y: view.y, scale: view.scale.x, width, height };
    zoom.value = Math.round((view.scale.x / base) * 100);
    detail = view.scale.x >= lodDetailLabelMinScale;
  }
  function fit() {
    if (!ready.value) return;
    base = fitScene(app, view, shapes.value);
    sync();
  }
  function focusSelection() {
    if (!ready.value || !ed.ids.value.length) return;
    const items = shapes.value.filter((o) => chosen.value.has(o.b.id));
    const { x, y } = groupBounds(items);
    for (const { b, s } of ed.picks.value) {
      const p = world(b, s);
      x[0] = Math.min(x[0], p.x - 9);
      x[1] = Math.max(x[1], p.x + 9);
      y[0] = Math.min(y[0], p.y - 9);
      y[1] = Math.max(y[1], p.y + 9);
    }
    if (!Number.isFinite(x[0])) return;
    const { width, height } = app.screen,
      m = plan.value.metersPerUnit;
    // focusViewport uses meters and an X/Z plane. Pixi uses drawing units and X/Y.
    const frame = focusViewport(
      { x: 0, z: 0, width: (width * m) / base, depth: (height * m) / base },
      { minX: x[0] * m, maxX: x[1] * m, minZ: y[0] * m, maxZ: y[1] * m },
      0.09,
      8,
      { width, height },
    );
    view.setZoom(Math.min(10, (width * m) / frame.width), false);
    view.moveCenter(
      (frame.x + frame.width / 2) / m,
      (frame.z + frame.depth / 2) / m,
    );
    sync();
  }
  function scale(k: number) {
    if (ready.value) {
      view.setZoom(view.scale.x * k, true);
      sync();
    }
  }
  function resize() {
    if (!host || !ready.value) return;
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h || (camera.value.width === w && camera.value.height === h))
      return;
    if (camera.value.width) cancel();
    app.renderer.resize(w, h);
    view.resize(w, h);
    fit();
  }
  function position(e: PointerInput) {
    const p = view.local(
      app.canvas.getBoundingClientRect(),
      e.clientX,
      e.clientY,
    );
    return view.toWorld(p.x, p.y);
  }

  async function mount(element: HTMLElement) {
    if (closed || host)
      throw new VenueError(
        closed ? "DISPOSED" : "CONFLICT",
        "Scene already mounted or disposed",
      );
    host = element;
    app = new Application();
    try {
      await app.init({
        autoStart: false,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: resolveRenderResolution(options?.maxResolution, false),
        preference: "webgl",
      });
      if (closed) {
        app.destroy(true);
        return;
      }
      initialized = true;
      const canvas = app.canvas;
      host.appendChild(canvas);
      queue.attach(canvas);
      toolsPort.attach(canvas);
      view = new CameraContainer();
      app.stage.addChild(view);
      layers.attach(view);
      if (options?.camera?.wheel !== false) {
        view.wheel(canvas, {
          trackpadPinch: options?.camera?.trackpadPinch !== false,
        });
      }
      view.clampZoom({
        minScale: options?.camera?.minScale ?? 0.001,
        maxScale: options?.camera?.maxScale ?? 10,
      });
      view.on("zoomed", sync);
      view.on("moved", sync);
      canvas.addEventListener("pointerleave", clearHover);
      let prior: string[] | undefined;
      pointers = bindPointers(canvas, view, sync, {
        pan: options?.camera?.pan,
        mouseTapSlop: options?.gesture?.mouseTapSlop,
        touchTapSlop: options?.gesture?.touchTapSlop,
        tools: {
          down(e) {
            if (toolsPort.down(e)) return;
            prior = e.pointerType === "touch" ? [...ed.ids.value] : undefined;
            down(e);
          },
          move(e) {
            if (!toolsPort.route(e)) move(e);
          },
          end(e) {
            prior = undefined;
            if (!toolsPort.route(e, true)) end(e);
          },
          cancel() {
            toolsPort.cancel();
            cancelTool();
            if (prior) ed.select(prior);
            prior = undefined;
          },
        },
      });
      ready.value = true;
      resize();
      queue.cancel();
      draw();
      observer = new ResizeObserver(resize);
      observer.observe(host);
    } catch (e) {
      destroy();
      options?.onError?.(e);
      tooltip.value =
        "WebGL initialization failed; ensure WebGL is enabled in the browser.";
    }
  }
  function destroy() {
    if (closed) return;
    stop.forEach((off) => off());
    cancel();
    closed = true;
    text.dispose();
    layers.destroy();
    observer?.disconnect();
    toolsPort.destroy();
    queue.destroy();
    if (initialized) {
      const canvas = app.canvas;
      pointers?.destroy();
      canvas.removeEventListener("pointerleave", clearHover);
      overview.destroy();
      app.destroy(true, { children: true });
    } else {
      overview.destroy();
    }
    painted.clear();
    ready.value = false;
    host = undefined;
  }
  return {
    ...text.api,
    ...layers.api,
    toolkit: toolsPort.api,
    /** Merge appearance settings without changing the drawing or its history. */
    setTheme(next: ViewerTheme) {
      if (closed) return;
      theme = mergeViewerTheme(theme, next);
      themeVersion++;
      overviewDirty = true;
      redraw();
    },
    textureBudget: () => cacheUsage(limits, overview, painted),
    trimCaches() {
      if (closed) return;
      painted.release();
      overview.release();
      redraw();
    },
    pick(event: PointerInput) {
      if (!ready.value) return;
      const hit = input.hit(position(event));
      return (
        hit?.seat?.id ?? (hit?.o.b.kind === "standing" ? hit.o.b.id : undefined)
      );
    },
    pickTarget(event: PointerInput) {
      if (!ready.value) return;
      const hit = input.hit(position(event));
      if (!hit) return;
      return {
        blockId: hit.o.b.id,
        ...(hit.seat ? { seatId: hit.seat.id } : {}),
        kind: hit.o.b.kind,
        locked: !!hit.o.geometryLocked,
      };
    },
    camera,
    moveCenter(x: number, y: number) {
      if (!ready.value || !Number.isFinite(x) || !Number.isFinite(y)) return;
      view.moveCenter(x, y);
      sync();
    },
    focusSelection,
    measurement: input.measurement,
    mount,
    destroy,
    redraw,
    clearHover,
    fit,
    scale,
    zoom,
    space,
    tooltip,
    ready,
    cancel,
    corners,
    polygonKey,
    finishPolygon,
    clearPolygon,
    distances,
    brushing,
    clearCurve: input.clearCurve,
    busy: () => toolsPort.api.busy || input.busy(),
    setAlt: input.setAlt,
  };
}
