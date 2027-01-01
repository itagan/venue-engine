<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { createPixiViewer } from "@itagan/venue-engine/viewer";
import type { VenueDocument } from "@itagan/venue-engine";
import { withBase } from "vitepress";

const props = defineProps<{ en: boolean; scene: "theatre" | "meeting" | "exhibition" }>();
const emit = defineEmits<{ "switch-scene": [scene: "theatre" | "meeting" | "exhibition"] }>();
const meeting = computed(() => props.scene === "meeting");
const exhibition = computed(() => props.scene === "exhibition");
const boothId = ref("");
const showFeatures = ref(true);
const t = (zh: string, en: string) => props.en ? en : zh;
const host = ref<HTMLElement>();
const state = ref<"loading" | "ready" | "error">("loading");
const backend = ref("");
const count = ref(0);
const selection = ref<string[]>([]);
const seatName = ref("");
const note = ref("");
let viewer: ReturnType<typeof createPixiViewer> | undefined;
let doc: VenueDocument | undefined;
let stopped = false;
const blocked = new Set<string>();
const picked = computed(() => exhibition.value ? Number(Boolean(boothId.value)) : selection.value.length);
const playable = computed(() => state.value === "ready");
const liveText = computed(() => state.value === "ready" ? backend.value || "2D" : state.value === "error" ? t("未加载", "Unavailable") : t("加载中", "Loading"));

function refresh() {
  if (!viewer) return;
  selection.value = [...viewer.selection];
  const s = viewer.getSeat(selection.value.at(-1) ?? "");
  const entity = doc?.entities.find(e => e.id === s?.entityId);
  seatName.value = s ? [entity?.name, s.rowLabel, s.seatLabel].filter(Boolean).join(" · ") : "";
}
function toggle(id: string) {
  if (!viewer || !playable.value) return;
  if (blocked.has(id)) {
    note.value = meeting.value ? t("该席位为模拟已分配，请尝试其他席位。", "This seat is marked as assigned. Try another seat.") : t("该座位为模拟已售，可尝试其他席位。", "This seat is marked as sold. Try another seat.");
    return;
  }
  note.value = "";
  const next = new Set(viewer.selection);
  if (!next.delete(id)) next.add(id);
  viewer.select([...next]);
  refresh();
}
function inspectBooth(id: string, focus = false) {
  if (!viewer || !doc || !playable.value) return;
  const booth = doc.entities.find(e => e.id === id && e.layerId === "booths");
  if (!booth) return;
  boothId.value = id;
  note.value = t("展位 ", "Booth ") + booth.name + " · " + booth.width + " × " + booth.depth + " m";
  if (focus) viewer.focusEntity(id, { durationMs: 260, minScale: 1.4 });
}
function toggleFeatures() {
  if (!viewer || !playable.value) return;
  showFeatures.value = !showFeatures.value;
  viewer.setLayerVisible("features", showFeatures.value);
}
function selectExample() {
  if (!viewer || !doc || !playable.value) return;
  if (exhibition.value) {
    const index = doc.entities.findIndex(e => e.id === boothId.value);
    const entity = doc.entities[(index + 1) % doc.entities.length];
    if (entity) inspectBooth(entity.id, true);
    return;
  }
  const s = doc.seats.find(s => !blocked.has(s.id) && !s.disabled && !viewer!.selection.includes(s.id));
  if (!s) return;
  toggle(s.id);
  viewer.focusSeat(s.id, { durationMs: 260, minScale: 1.8 });
}
function clear() {
  if (!viewer) return;
  viewer.select([]);
  boothId.value = "";
  note.value = "";
  refresh();
  if (exhibition.value) fit();
}
function fitOptions() {
  return exhibition.value && doc?.room ? { padding: 24, bounds: { minX: -doc.room.width / 2, maxX: doc.room.width / 2, minZ: -doc.room.depth / 2, maxZ: doc.room.depth / 2 } } : {};
}
function fit() { viewer?.fit({ ...fitOptions(), durationMs: 220 }); }
function zoom(scale: number) { viewer?.scale(scale); }

onMounted(async () => {
  let pending: ReturnType<typeof createPixiViewer> | undefined;
  try {
    const [{ createPixiViewer }, { toVenueDocument }, { fixture }, { meetingFixture }, { exhibitionFixture }] = await Promise.all([
      import("@itagan/venue-engine/viewer"),
      import("@itagan/venue-engine"),
      import("../../../apps/playground/src/fixtures"),
      import("./meeting-fixture"),
      import("./exhibition-fixture"),
    ]);
    if (stopped || !host.value) return;
    if (exhibition.value) {
      doc = exhibitionFixture();
    } else if (meeting.value) {
      doc = meetingFixture();
    } else {
      const plan = fixture(1000);
      plan.name = "Venue Engine live demo";
      plan.areas[0].blocks[0].name = "STAGE";
      plan.bands = plan.bands.map((b, i) => ({ ...b, color: ["#dc9860", "#4b9e88", "#6694cd", "#8e83c2"][i] ?? b.color }));
      doc = toVenueDocument(plan);
    }
    count.value = exhibition.value ? doc.entities.length : doc.seats.length;
    const v = createPixiViewer(doc, {
      theme: { background: "#e9f0ec", gridColor: "#d9e5df", selectionStroke: "#103c40", seat: { shape: "circle" } },
      renderBackend: "auto",
      grid: true,
      minHitRadiusPx: 9,
      labels: { canvasAriaLabel: exhibition.value ? "Interactive exhibition layout" : "Interactive seating demo" },
      onRenderBackendChange(info) { backend.value = info.backend.toUpperCase(); },
    });
    viewer = v;
    pending = v;
    v.onPick(toggle);
    if (exhibition.value) v.onPickEntity(id => inspectBooth(id));
    await v.mount(host.value);
    if (stopped) { v.destroy(); return; }
    doc.seats.forEach((s, i) => { if (i % 17 === 0) blocked.add(s.id); });
    if (!exhibition.value) v.setSeatStates(new Map([...blocked].map(id => [id, { color: "#a2b0ad", alpha: 0.5 }])));
    v.fit(fitOptions());
    state.value = "ready";
  } catch {
    pending?.destroy();
    viewer = undefined;
    if (!stopped) state.value = "error";
  }
});
onBeforeUnmount(() => {
  stopped = true;
  if (state.value !== "loading") viewer?.destroy();
  viewer = undefined;
});
</script>

<template>
  <div class="ve-live">
    <div class="ve-live-head">
      <div class="ve-window-title"><span class="ve-live-dot" :class="{ ready: playable }"></span>{{ t("交互式会场", "Interactive venue") }}</div>
      <div class="ve-live-meta"><span>{{ count ? count.toLocaleString() : "—" }} {{ exhibition ? t("展位 · 0 座", "booths · 0 seats") : t("示例席位", "demo seats") }}</span><span>{{ liveText }}</span></div>
    </div>
    <div class="ve-scene-switch" :aria-label="t('选择示例场馆', 'Choose a demo venue')">
      <button type="button" :aria-pressed="scene === 'theatre'" @click="emit('switch-scene', 'theatre')">{{ t("演出选座", "Live-event seating") }}</button>
      <button type="button" :aria-pressed="meeting" @click="emit('switch-scene', 'meeting')">{{ t("会务排座", "Meeting seating") }}</button>
      <button type="button" :aria-pressed="exhibition" @click="emit('switch-scene', 'exhibition')">{{ t("空间搭建", "Exhibition") }}</button>
      <a :href="withBase('/playground/workbench.html?demo=three')" target="_self">{{ t("3D 示例", "3D demo") }} <span aria-hidden="true">→</span></a>
    </div>
    <div class="ve-map">
      <div ref="host" class="ve-map-host" aria-label="Interactive venue SDK canvas"></div>
      <div v-if="state !== 'ready'" class="ve-map-placeholder">
        <svg width="112" height="70" viewBox="0 0 112 70" aria-hidden="true"><path d="M12 10h88M18 23h76M24 36h64M29 49h54M36 62h40" stroke="#72938a" stroke-width="5" stroke-dasharray="3 6" stroke-linecap="round" fill="none"/></svg>
        <span>{{ state === 'loading' ? t("正在初始化真实 SDK 画布", "Initializing the SDK canvas") : t("画布暂不可用，请打开完整演示", "Canvas unavailable. Try the full demo.") }}</span>
        <a v-if="state === 'error'" :href="withBase('/playground/workbench.html?demo=viewer')" target="_self">{{ t("打开完整演示", "Open full demo") }}</a>
      </div>
      <div class="ve-map-controls" aria-label="Map controls">
        <button type="button" :disabled="!playable" :aria-label="t('放大', 'Zoom in')" @click="zoom(1.25)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button>
        <button type="button" :disabled="!playable" :aria-label="t('缩小', 'Zoom out')" @click="zoom(.8)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg></button>
        <button type="button" :disabled="!playable" :aria-label="t('查看全场', 'Fit venue')" @click="fit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5H5v4m10-4h4v4M5 15v4h4m10-4v4h-4"/></svg></button>
      </div>
    </div>
    <div class="ve-live-context">
      <div v-if="exhibition" class="ve-live-legend"><span><i class="available"></i>{{ t("展位", "Booths") }}</span><span><i class="sold"></i>{{ t("区域与通道辅助层", "Zones & aisles layer") }}</span></div>
      <div v-else class="ve-live-legend"><span><i class="available"></i>{{ t("可选", "Available") }}</span><span><i class="sold"></i>{{ meeting ? t("模拟已分配", "Mock assigned") : t("模拟已售", "Mock sold") }}</span><span><i class="chosen"></i>{{ t("已选", "Selected") }}</span></div>
      <div aria-live="polite" class="ve-picked">{{ exhibition ? t("已查看", "Inspected") : t("已选", "Selected") }} <strong>{{ picked }}</strong></div>
    </div>
    <div class="ve-live-action">
      <span class="ve-selection-caption" aria-live="polite">{{ note || seatName || (exhibition ? t("点击展位查看尺寸，或切换辅助图层", "Click a booth to inspect dimensions or toggle layers") : meeting ? t("圆桌、直排、舞台、通道及出入口", "Round tables, rows, stage, aisles & entrances") : t("拖动、缩放，或点击座位", "Pan, zoom, or click a seat")) }}</span>
      <button type="button" class="ve-demo-button" :disabled="!playable" @click="selectExample">{{ exhibition ? t("定位展位", "Focus booth") : t("选择示例席位", "Select a seat") }}</button>
      <button v-if="exhibition" type="button" class="ve-clear-button" :disabled="!playable" :aria-pressed="showFeatures" @click="toggleFeatures">{{ showFeatures ? t("隐藏辅助层", "Hide guides") : t("显示辅助层", "Show guides") }}</button>
      <button type="button" class="ve-clear-button" :disabled="!playable || !picked" @click="clear">{{ t("清空", "Clear") }}</button>
    </div>
  </div>
</template>
