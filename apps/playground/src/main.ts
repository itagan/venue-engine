import "./style.css";
import { toVenueDocument, type VenueDocument } from "@itagan/venue-engine";
import { createPixiViewer } from "@itagan/venue-engine/viewer";
import { VenueEditor, type Tool } from "@itagan/venue-engine/editor";
import { bands, fixture } from "./fixtures";
import { frame, measure } from "./benchmark";
const el = (id: string) => document.getElementById(id)!;
const btn = (id: string) => el(id) as HTMLButtonElement;
const size = el("size") as HTMLSelectElement,
  host = el("map");
const number = (n: number) => n.toLocaleString("en-US");
let viewer: ReturnType<typeof createPixiViewer> | undefined,
  editor: VenueEditor | undefined;
let plan = fixture(+size.value),
  doc: VenueDocument,
  editing = false,
  busy = false,
  first = 0;
let report: Awaited<ReturnType<typeof measure>> | undefined;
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
  ))
    button.disabled = flag;
  size.disabled = flag;
  btn("run").disabled = flag || editing || !viewer || !doc?.seats.length;
  btn("export").disabled = flag || !report;
  btn("focus").disabled = flag || !doc?.seats.length;
  btn("clear").disabled = flag || !viewer?.selection.length;
}
function refreshSelection() {
  if (!viewer) return;
  const ids = viewer.selection;
  el("selected").textContent = String(ids.length);
  btn("clear").disabled = !ids.length;
  el("chips").replaceChildren();
  if (!ids.length) el("chips").textContent = "点击画布中的座位开始选座";
  for (const id of ids) {
    const seat = viewer.getSeat(id)!;
    const item = document.createElement("button");
    item.textContent =
      doc.entities.find((e) => e.id === seat.entityId)?.name +
      " · " +
      seat.rowLabel +
      "排 " +
      seat.seatLabel +
      "座 ×";
    item.onclick = () => toggle(id);
    el("chips").append(item);
  }
  btn("focus").textContent = ids.length ? "定位已选座位" : "定位示例座位";
}
function toggle(id: string) {
  if (!viewer || busy || !viewer.getSeat(id)) return;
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
  el("benchSize").textContent = editing ? "仅浏览模式" : n;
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
  "拖动平移，滚轮或双指缩放。再次点击同一座位可取消选择。";
async function load(edit: boolean, reset = false) {
  if (busy) return;
  lock(true);
  message("正在载入会场…");
  el("live").textContent = "加载中";
  try {
    await frame();
    if (reset) plan = fixture(+size.value);
    else if (editor) plan = editor.exportPlan();
    viewer?.destroy();
    editor?.destroy();
    viewer = undefined;
    editor = undefined;
    editing = edit;
    report = undefined;
    first = 0;
    metrics();
    el("view").setAttribute("aria-pressed", String(!editing));
    el("edit").setAttribute("aria-pressed", String(editing));
    el("mode").textContent = editing ? "绘制工具" : "座位交互";
    el("viewer").hidden = editing;
    el("editor").hidden = !editing;
    el("hint").textContent = editing
      ? "拖动排块或绘制新座排，双指缩放。切回浏览可试选，切换场景会重置修改。"
      : defaultHint;
    if (edit) {
      editor = new VenueEditor({ container: host, data: plan, labels });
      await editor.ready;
      editor.on("change", updateCount);
      tool("select");
    } else {
      doc = toVenueDocument(plan);
      const start = performance.now();
      let backendLabel = "WebGL 就绪";
      viewer = createPixiViewer(doc, {
        labels,
        renderBackend: "auto",
        onRenderBackendChange(info) {
          backendLabel =
            info.backend === "canvas"
              ? "Canvas 2D 降级"
              : info.backend === "webgpu"
                ? "WebGPU 就绪"
                : "WebGL 就绪";
        },
      });
      const syncCinemaLock = () => {
        if (!viewer || editing) return;
        if (+size.value !== 120) {
          viewer.setCameraOptions({ pan: true, zoom: true });
          return;
        }
        const m = viewer.getViewportMetrics({ padding: 24 });
        const allowMove = m.overflows || m.scale > m.baseScale * 1.02;
        viewer.setCameraOptions({ pan: allowMove, zoom: allowMove });
        el("hint").textContent = allowMove
          ? "当前已放大/超屏，可自由拖动与缩放；点击「适应画布」恢复全览锁定。"
          : "影院小厅全览完整可见，已自动锁定误触平移/缩放；点击「定位示例座位」体验缓动放大。";
      };
      viewer.onPick(toggle);
      viewer.onViewportChange(syncCinemaLock);
      viewer.onHover((id) => {
        if (editing || !viewer) return;
        const seat = id ? viewer.getSeat(id) : undefined;
        if (!seat) {
          syncCinemaLock();
          return;
        }
        const name = doc.entities.find((e) => e.id === seat.entityId)?.name ?? "";
        el("hint").textContent = `悬停：${name} · ${seat.rowLabel}排 ${seat.seatLabel}座`;
      });
      await viewer.mount(host);
      await frame();
      await frame();
      first = performance.now() - start;
      syncCinemaLock();
      refreshSelection();
      el("live").textContent = backendLabel;
    }

    updateCount();
    metrics();
    message();
    if (editing) el("live").textContent = "编辑就绪";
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
  if (editing) void load(false);
};
el("edit").onclick = () => {
  if (!editing) void load(true);
};
size.onchange = () => void load(editing, true);
el("reset").onclick = () => void load(editing, true);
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
    editing
      ? `import { VenueEditor } from "@itagan/venue-engine/editor"

const editor = new VenueEditor({ container, data: plan })
await editor.ready
editor.setTool("rows")
const snapshot = editor.exportDocument()
editor.destroy()`
      : `import { createPixiViewer } from "@itagan/venue-engine/viewer"

const viewer = createPixiViewer(snapshot)
viewer.onPick(id => viewer.select([id]))
await viewer.mount(container)

// 离开页面时
viewer.destroy()`,
  );
el("details").onclick = () =>
  show(
    "测试说明",
    "首次显示从创建 Viewer 开始，到挂载后的第二次动画帧回调为止，不含数据生成。\n\n平移和缩放各连续操作 36 帧，展示每次操作到下一动画帧的中位耗时。\n\n命中检测在聚焦座位后运行 30 组，每组 100 次，校验返回 ID，展示每组单次平均耗时的中位数。\n\n导出包含 P95 及原始样本。测试期间请保持页面可见。",
  );
el("close").onclick = () => dialog.close();
watchZoom();
void load(false);
