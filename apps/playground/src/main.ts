import "./style.css";
import {
  toVenueDocument,
  type SeatVisualState,
  type VenueDocument,
} from "@itagan/venue-engine";
import {
  createPixiViewer,
  type RenderBackendPreference,
} from "@itagan/venue-engine/viewer";
import {
  createSeatOverlaySync,
  createSeatStateSync,
  type SeatOverlay,
} from "@itagan/venue-engine/scene";
import { VenueEditor, type Tool } from "@itagan/venue-engine/editor";
import { bands, fixture } from "./fixtures";
import { frame, measure } from "./benchmark";
import { createPlaygroundMinimap, type MinimapController } from "./minimap";
import {
  buildSampleRoute,
  DEMO_AVATAR_ICON_URL,
  mountThreeShowcase,
  recommendContiguousSeats,
  renderRowRail,
  runEditorPreflight,
} from "./showcase";

const el = (id: string) => document.getElementById(id)!;
const btn = (id: string) => el(id) as HTMLButtonElement;
const size = el("size") as HTMLSelectElement;
const backendSel = el("backend") as HTMLSelectElement;
const host = el("map");
const railEl = el("rail");
const number = (n: number) => n.toLocaleString("en-US");

type ViewMode = "2d" | "edit" | "3d";
const requestedDemo = new URLSearchParams(location.search).get("demo");
const demo = ["viewer", "seating", "editor", "three"].find(
  (name) => name === requestedDemo,
);
const initialMode: ViewMode =
  demo === "editor" ? "edit" : demo === "three" ? "3d" : "2d";
if (demo) {
  el("metrics").hidden = true;
  el("view").hidden = demo === "editor";
  el("edit").hidden = demo !== "editor";
  el("view3d").hidden = demo !== "three";
  el("recommendations").hidden = demo === "viewer";
  el("decorations").hidden = demo === "seating";
  document.body.dataset.demo = demo;
  if (demo === "seating") size.value = "120";
}
let mode: ViewMode = "2d";
let viewer: ReturnType<typeof createPixiViewer> | undefined;
let editor: VenueEditor | undefined;
let viewer3d: Awaited<ReturnType<typeof mountThreeShowcase>> | undefined;
let seatStateSync: ReturnType<typeof createSeatStateSync> | undefined;
let seatOverlaySync: ReturnType<typeof createSeatOverlaySync> | undefined;
let minimap: MinimapController | undefined;

let plan = fixture(+size.value);
let doc: VenueDocument;
let busy = false;
let first = 0;
let report: Awaited<ReturnType<typeof measure>> | undefined;

let railSide: "off" | "left" | "right" = "off";
let circleSeat = false;
let avatarMode = false;
let routeMode = false;
let soldIds = new Set<string>();
let heldIds = new Set<string>();

const target = () => doc.seats[Math.floor(doc.seats.length * 0.375)]?.id;

function message(text = "") {
  el("message").hidden = !text;
  el("message").textContent = text;
}

function lock(flag: boolean) {
  busy = flag;
  host.style.pointerEvents = flag ? "none" : "";
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "main button",
  )) {
    button.disabled = flag;
  }
  size.disabled = flag;
  backendSel.disabled = flag || mode !== "2d";
  for (const id of ["plus", "minus", "fit"]) {
    btn(id).disabled = flag || (Boolean(demo) && mode === "3d");
  }
  btn("run").disabled = flag || mode !== "2d" || !viewer || !doc?.seats.length;
  btn("export").disabled = flag || !report;
  btn("focus").disabled = flag || mode !== "2d" || !doc?.seats.length;
  btn("clear").disabled =
    flag || mode === "edit" || !(viewer?.selection.length || viewer3d);
}

function buildSeatStates(): Map<string, SeatVisualState> {
  const states = new Map<string, SeatVisualState>();
  for (const id of soldIds) states.set(id, { color: "#94a3b8", alpha: 0.45 });
  for (const id of heldIds) states.set(id, { color: "#f59e0b", alpha: 0.75 });
  return states;
}

function buildSeatOverlays(
  selectedIds: readonly string[],
): Map<string, SeatOverlay> {
  const overlays = new Map<string, SeatOverlay>();
  for (const id of selectedIds) {
    overlays.set(id, {
      ringColor: "#087764",
      ...(avatarMode
        ? {
            icon: {
              url: DEMO_AVATAR_ICON_URL,
              size: 13,
              shape: "circle",
              offset: { x: 0, y: -12 },
            },
          }
        : {}),
    });
  }
  return overlays;
}

function syncSceneState() {
  const states = buildSeatStates();
  if (viewer && seatStateSync && seatOverlaySync) {
    seatStateSync.update(states);
    seatOverlaySync.update(buildSeatOverlays(viewer.selection));
  }
  if (viewer3d) {
    viewer3d.syncState(states);
  }
}

function syncOverlaysAndRoutes() {
  if (!viewer) return;
  if (seatOverlaySync) {
    seatOverlaySync.update(buildSeatOverlays(viewer.selection));
  }
  viewer.setRouteOverlays(
    routeMode ? buildSampleRoute(doc, viewer.selection.at(-1)) : [],
  );
  if (railSide === "off") {
    renderRowRail(railEl, [], "off");
  } else {
    renderRowRail(railEl, viewer.projectRowRail(), railSide);
  }
}

function refreshSelection() {
  const ids = viewer?.selection ?? [];
  el("selected").textContent = String(ids.length);
  btn("clear").disabled = !ids.length;
  el("chips").replaceChildren();
  if (!ids.length) el("chips").textContent = "点击画布中的座位开始选座";
  for (const id of ids) {
    const seat = viewer?.getSeat(id);
    if (!seat) continue;
    const item = document.createElement("button");
    item.textContent =
      (doc.entities.find((e) => e.id === seat.entityId)?.name ?? "") +
      " · " +
      seat.rowLabel +
      "排 " +
      seat.seatLabel +
      "座 ×";
    item.onclick = () => toggle(id);
    el("chips").append(item);
  }
  btn("focus").textContent = ids.length ? "定位已选座位" : "定位示例座位";
  syncOverlaysAndRoutes();
}

function toggle(id: string) {
  if (!viewer || busy || !viewer.getSeat(id)) return;
  if (soldIds.has(id) || heldIds.has(id)) {
    message("该座位已在模拟售控中（灰/黄不可选），可点击「重置状态」恢复");
    return;
  }
  message();
  const picked = new Set(viewer.selection);
  if (!picked.delete(id)) picked.add(id);
  viewer.select([...picked]);
  refreshSelection();
}

function metrics() {
  for (const id of ["pan", "scale", "pick"] as const) {
    const v = report?.[id].p50;
    el(id).textContent =
      v == null
        ? "—"
        : id === "pick" && v < 0.001
          ? "<0.001"
          : v.toFixed(id === "pick" ? 3 : 1);
  }
  el("first").textContent = first ? first.toFixed(0) : "—";
}

function updateCount() {
  const n = number(editor?.stats.total ?? doc.seats.length) + " 座";
  el("count").textContent = n;
  el("benchSize").textContent =
    mode === "2d" ? n : mode === "edit" ? "编辑模式" : "3D 视图";
}

function tool(t: Tool) {
  editor?.setTool(t);
  document
    .querySelectorAll<HTMLElement>("[data-tool]")
    .forEach((b) =>
      b.setAttribute("aria-pressed", String(b.dataset.tool === t)),
    );
}

const labels = {
  companion: "伴",
  emptyBlock: "空",
  standingCapacity: (name: string, capacity: number) =>
    `${name} · ${capacity} 人`,
  canvasAriaLabel: "SDK Playground 画布",
};

const defaultHint =
  demo === "seating"
    ? "先模拟售控，再推荐 2 或 3 座。推荐只会选取同一排内连续的可用座位。"
    : demo === "viewer"
      ? "点击选座，拖动平移，滚轮或双指缩放。切换排号条、座位主题和导引覆盖层观察效果。"
      : "拖动平移，滚轮或双指缩放；可用右侧面板体验连座、售控、小地图与 3D 联动。";

function syncButtonStates() {
  const railLabels = {
    off: "排号条: 关",
    left: "排号条: 左",
    right: "排号条: 右",
  };
  btn("railMode").textContent = railLabels[railSide];
  btn("railMode").setAttribute("aria-pressed", String(railSide !== "off"));
  btn("circleSeat").setAttribute("aria-pressed", String(circleSeat));
  btn("avatarMode").setAttribute("aria-pressed", String(avatarMode));
  btn("routeMode").setAttribute("aria-pressed", String(routeMode));
}

async function load(nextMode: ViewMode, reset = false) {
  if (busy) return;
  lock(true);
  message("正在载入会场…");
  el("live").textContent = "加载中";
  try {
    await frame();
    if (reset) {
      plan = fixture(+size.value);
      soldIds.clear();
      heldIds.clear();
    } else if (editor) {
      plan = editor.exportPlan();
    }
    seatStateSync?.reset();
    seatStateSync = undefined;
    seatOverlaySync?.reset();
    seatOverlaySync = undefined;
    minimap?.destroy();
    minimap = undefined;
    viewer?.destroy();
    viewer = undefined;
    editor?.destroy();
    editor = undefined;
    viewer3d?.destroy();
    viewer3d = undefined;
    renderRowRail(railEl, [], "off");

    mode = nextMode;
    report = undefined;
    first = 0;
    metrics();
    el("view").setAttribute("aria-pressed", String(mode === "2d"));
    el("edit").setAttribute("aria-pressed", String(mode === "edit"));
    el("view3d").setAttribute("aria-pressed", String(mode === "3d"));
    el("mode").textContent =
      mode === "edit" ? "绘制工具" : mode === "3d" ? "3D 协同" : "座位交互";
    el("viewer").hidden = mode !== "2d";
    el("three-actions").hidden = !demo || mode !== "3d";
    el("editor").hidden = mode !== "edit";
    el("hint").textContent =
      mode === "edit"
        ? "拖动排块或绘制新座排，点击「布局预检」检查重叠与净距。"
        : mode === "3d"
          ? "3D 立体视角与 2D 共用同一 VenueDocument 与售控状态，鼠标拖拽旋转。"
          : defaultHint;

    doc = toVenueDocument(plan);
    if (mode === "edit") {
      editor = new VenueEditor({ container: host, data: plan, labels });
      await editor.ready;
      editor.on("change", updateCount);
      tool("select");
      el("live").textContent = "编辑就绪";
    } else if (mode === "3d") {
      const start = performance.now();
      viewer3d = await mountThreeShowcase(host, doc, buildSeatStates());
      first = performance.now() - start;
      el("live").textContent = "Three.js 3D 就绪";
    } else {
      const start = performance.now();
      let backendLabel = "WebGL 就绪";
      viewer = createPixiViewer(doc, {
        labels,
        minHitRadiusPx: 10,
        renderBackend: backendSel.value as RenderBackendPreference,
        theme: circleSeat ? { seat: { shape: "circle", size: 15 } } : undefined,
        onRenderBackendChange(info) {
          backendLabel =
            info.backend === "canvas"
              ? info.fallbackFrom?.length
                ? "Canvas 2D 降级"
                : "Canvas 2D 就绪"
              : info.backend === "webgpu"
                ? "WebGPU 就绪"
                : "WebGL 就绪";
        },
      });
      seatStateSync = createSeatStateSync(viewer);
      seatOverlaySync = createSeatOverlaySync(viewer);
      const syncCinemaLock = () => {
        if (!viewer || mode !== "2d") return;
        if (+size.value === 120) {
          const m = viewer.getViewportMetrics({ padding: 24 });
          const allowMove = m.overflows || m.scale > m.baseScale * 1.02;
          viewer.setCameraOptions({ pan: allowMove, zoom: allowMove });
        } else {
          viewer.setCameraOptions({ pan: true, zoom: true });
        }
        if (railSide !== "off") {
          renderRowRail(railEl, viewer.projectRowRail(), railSide);
        }
      };

      viewer.onPick(toggle);
      viewer.onViewportChange((vp) => {
        minimap?.updateViewport(vp.center);
        syncCinemaLock();
      });
      viewer.onHover((id) => {
        if (mode !== "2d" || !viewer) return;
        const seat = id ? viewer.getSeat(id) : undefined;
        if (!seat) {
          el("hint").textContent =
            +size.value === 120
              ? "影院小厅全览完整可见时已自动锁定防误触；点击「定位示例座位」体验缓动放大。"
              : defaultHint;
          return;
        }
        const name =
          doc.entities.find((e) => e.id === seat.entityId)?.name ?? "";
        el("hint").textContent =
          `悬停：${name} · ${seat.rowLabel}排 ${seat.seatLabel}座`;
      });

      await viewer.mount(host);
      await frame();
      await frame();
      first = performance.now() - start;

      minimap = createPlaygroundMinimap(
        el("map").parentElement!,
        doc,
        (wx, wz) => viewer?.moveCenter(wx, wz),
      );
      syncSceneState();
      syncCinemaLock();
      refreshSelection();
      el("live").textContent = backendLabel;
    }

    updateCount();
    metrics();
    message();
  } catch (error) {
    message(String(error));
    el("live").textContent = "载入失败";
  } finally {
    lock(false);
  }
}

function watchZoom() {
  const text = ((viewer ?? editor)?.zoom ?? 100) + "%";
  if (el("zoom").textContent !== text) el("zoom").textContent = text;
  requestAnimationFrame(watchZoom);
}

for (const band of bands) {
  const item = document.createElement("span");
  item.style.setProperty("--ink", band.color);
  item.textContent = band.name;
  el("legend").append(item);
}

el("view").onclick = () => {
  if (mode !== "2d") void load("2d");
};
el("edit").onclick = () => {
  if (mode !== "edit") void load("edit");
};
el("view3d").onclick = () => {
  if (mode !== "3d") void load("3d");
};
size.onchange = () => void load(mode, true);
backendSel.onchange = () => {
  if (mode === "2d") void load("2d");
};
el("reset").onclick = () => void load(mode, true);
el("clear").onclick = () => {
  viewer?.select([]);
  refreshSelection();
};
el("focus").onclick = () =>
  viewer?.focusSeat(viewer.selection.at(-1) ?? target(), {
    durationMs: 260,
    minScale: 1.8,
  });
el("fit").onclick = el("all").onclick = () => {
  if (viewer) viewer.fit({ durationMs: 240 });
  else editor?.fit();
};
el("plus").onclick = () => (viewer ?? editor)?.scale(1.25);
el("minus").onclick = () => (viewer ?? editor)?.scale(0.8);
el("undo").onclick = () => editor?.undo();
el("redo").onclick = () => editor?.redo();

const pickContiguous = (count: number) => {
  if (!viewer || !doc) return;
  const blocked = new Set([...soldIds, ...heldIds]);
  const ids = recommendContiguousSeats(doc, blocked, count);
  if (!ids.length) {
    message(`未找到可用的 ${count} 连座`);
    return;
  }
  message(`已推荐 ${ids.length} 连座并平滑居中`);
  viewer.select(ids);
  viewer.focusSelection({ durationMs: 260, maxZoom: 2.2, padding: 48 });
  refreshSelection();
};
el("rec2").onclick = () => pickContiguous(2);
el("rec3").onclick = () => pickContiguous(3);

el("simSold").onclick = el("three-stock").onclick = () => {
  if (!doc || (!viewer && !viewer3d)) return;
  const currentSel = new Set(viewer?.selection);
  let added = 0;
  for (
    let i = 0;
    i < doc.seats.length &&
    added < Math.max(8, Math.floor(doc.seats.length * 0.08));
    i += 7
  ) {
    const id = doc.seats[i].id;
    if (currentSel.has(id) || soldIds.has(id) || heldIds.has(id)) continue;
    if (added % 3 === 0) heldIds.add(id);
    else soldIds.add(id);
    added++;
  }
  syncSceneState();
  message(
    `已增量更新：已售 ${soldIds.size} 席 / 预留 ${heldIds.size} 席（未重建画布）`,
  );
};

el("resetState").onclick = el("three-reset").onclick = () => {
  soldIds.clear();
  heldIds.clear();
  syncSceneState();
  message("已清空模拟售控状态");
};

el("railMode").onclick = () => {
  railSide =
    railSide === "off" ? "left" : railSide === "left" ? "right" : "off";
  syncButtonStates();
  syncOverlaysAndRoutes();
};

el("circleSeat").onclick = () => {
  circleSeat = !circleSeat;
  syncButtonStates();
  if (mode === "2d") void load("2d");
};

el("avatarMode").onclick = () => {
  avatarMode = !avatarMode;
  syncButtonStates();
  if (viewer && !viewer.selection.length && doc.seats[0]) {
    viewer.select([doc.seats[0].id]);
    refreshSelection();
  } else {
    syncOverlaysAndRoutes();
  }
};

el("routeMode").onclick = () => {
  routeMode = !routeMode;
  syncButtonStates();
  syncOverlaysAndRoutes();
};

el("preflight").onclick = () => {
  if (!editor) return;
  const issues = runEditorPreflight(editor.exportPlan());
  message(
    issues.length
      ? issues.join("；")
      : "预检通过：无重号、无站区重叠、空间净距合规",
  );
};

document
  .querySelectorAll<HTMLElement>("[data-tool]")
  .forEach((b) => (b.onclick = () => tool(b.dataset.tool as Tool)));

el("run").onclick = async () => {
  if (!viewer || busy) return;
  lock(true);
  report = undefined;
  metrics();
  message("正在采样平移、缩放和点选…");
  try {
    report = await measure(viewer, host, target());
    metrics();
    message();
  } catch (e) {
    message(String(e));
  } finally {
    viewer.fit();
    lock(false);
  }
};

el("export").onclick = () => {
  const data = {
    seats: doc.seats.length,
    firstMs: first,
    unit: "ms",
    ...report,
  };
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  link.download = "venue-" + doc.seats.length + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

const dialog = document.querySelector("dialog")!;
function show(title: string, body: string) {
  el("caption").textContent = title;
  el("snippet").textContent = body;
  dialog.showModal();
}

el("source").onclick = () =>
  show(
    "接入示例",
    mode === "edit"
      ? `import { VenueEditor } from "@itagan/venue-engine/editor"

const editor = new VenueEditor({ container, data: plan })
await editor.ready
editor.setTool("rows")
const snapshot = editor.exportDocument()
editor.destroy()`
      : mode === "3d"
        ? `import { mountThreeVenue } from "@itagan/venue-three"
import { createSceneSync } from "@itagan/venue-engine/scene"

const mounted = mountThreeVenue(container, doc)
const sync = createSceneSync(mounted)
sync.update({ seatStates })
mounted.dispose()`
        : `import { createPixiViewer } from "@itagan/venue-engine/viewer"
import { createSceneSync } from "@itagan/venue-engine/scene"

const viewer = createPixiViewer(doc, { renderBackend: "auto" })
const sync = createSceneSync(viewer)
viewer.onPick(id => viewer.select([id]))
await viewer.mount(container)`,
  );

el("details").onclick = () =>
  show(
    "测试说明",
    "首次显示从创建 Viewer 开始，到挂载后的第二次动画帧回调为止，不含数据生成。\n\n平移和缩放各连续操作 36 帧，展示每次操作到下一动画帧的中位耗时。\n\n命中检测在聚焦座位后运行 30 组，每组 100 次，校验返回 ID，展示每组单次平均耗时的中位数。\n\n导出包含 P95 及原始样本。测试期间请保持页面可见。",
  );

el("close").onclick = () => dialog.close();
syncButtonStates();
watchZoom();
void load(initialMode);
