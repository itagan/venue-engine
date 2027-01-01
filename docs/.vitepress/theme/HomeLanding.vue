<script setup lang="ts">
import { computed, ref } from "vue";
import { useData, withBase } from "vitepress";
import sdk from "../../../packages/venue-engine/package.json";
import VenueHero from "./VenueHero.vue";

const { lang } = useData();
const en = computed(() => lang.value.startsWith("en"));
const t = (zh: string, english: string) => en.value ? english : zh;
const install = `npm install -E @itagan/venue-engine@${sdk.version} 'pixi.js@>=8.14.0 <9'`;
const demoScene = ref<"theatre" | "meeting" | "exhibition">("theatre");
const copied = ref(false);
const copyStatus = ref("");
async function copyInstall() {
  try {
    await navigator.clipboard.writeText(install);
    copied.value = true;
    copyStatus.value = "";
    setTimeout(() => { copied.value = false; }, 1600);
  } catch {
    copyStatus.value = t("请手动选中命令复制。", "Select the command to copy it.");
  }
}
const demos = computed(() => [
  { number: "2D", kind: "viewer", name: t("二维选座", "2D seat maps"), desc: t("座位状态、定位、缩放与覆盖层。", "Seat states, focus, zoom and overlays."), href: "/playground/workbench.html?demo=viewer", api: "createPixiViewer" },
  { number: "EDIT", kind: "editor", name: t("布局编辑", "Layout editor"), desc: t("建模、绘制座排、撤销与空间预检。", "Model seat rows, undo changes and validate layouts."), href: "/playground/workbench.html?demo=editor", api: "VenueEditor" },
  { number: "3D", kind: "three", name: t("二维 / 三维", "2D / 3D"), desc: t("共享场馆文档与座位状态。", "Share a venue document and seat state."), href: "/playground/workbench.html?demo=three", api: "mountThreeVenue" },
  { number: "SEAT", kind: "seating", name: t("连座推荐", "Adjacent seats"), desc: t("按可用席位和约束推荐连续座位。", "Recommend adjacent seats under availability constraints."), href: "/playground/workbench.html?demo=seating", api: "contiguousRun" },
  { number: "SYNC", kind: "sync", name: t("视觉状态流", "Visual state feed"), desc: t("处理增量、断档和过期消息。", "Handle deltas, gaps and stale messages."), href: "/playground/lab.html?demo=feed", api: "createVisualFeed" },
  { number: "REV", kind: "revision", name: t("命令与修订", "Commands & revisions"), desc: t("预览、事务、提交与冲突校验。", "Preview, transact, commit and detect conflicts."), href: "/playground/lab.html?demo=commands", api: "createSceneSession" },
]);
const links = computed(() => [
  { name: t("快速接入", "Quick integration"), detail: t("从安装到第一张场馆图", "From installation to the first venue map"), href: "/guide/getting-started" },
  { name: t("框架接入", "Framework examples"), detail: t("原生、Vue、React 接入示例", "Vanilla JS, Vue and React examples"), href: "/guide/frameworks" },
  { name: t("架构与数据模型", "Architecture & data"), detail: t("理解 Plan、VenueDocument 和状态边界", "Understand Plan, VenueDocument and state boundaries"), href: "/guide/architecture" },
  { name: t("API 参考", "API reference"), detail: t("按入口查询完整公开契约", "Explore the public API contracts"), href: "/guide/api" },
]);
</script>
<template>
  <main class="ve-home">
    <section class="ve-shell ve-hero" aria-labelledby="ve-title">
      <div class="ve-hero-copy">
        <div class="ve-version"><span></span> v{{ sdk.version }} <span class="ve-version-divider"></span> TypeScript · MIT <span class="ve-stability-badge">{{ t("高速迭代中", "Active development") }}</span></div>
        <h1 id="ve-title">{{ t("构建真实空间，", "Build real spaces.") }}<br><em>{{ t("连接数字场馆。", "Create digital venues.") }}</em></h1>
        <p class="ve-lead">{{ t("Venue Engine 是面向数字场馆的开源空间引擎，提供物理与虚拟元素建模、分层渲染、2D / 3D 可视化与交互能力，面向影院演出选座、会务智能排座与展会空间搭建等场景。", "Venue Engine is an open-source spatial engine for digital venues. Model physical and virtual elements, render in layers, and connect interactive 2D and 3D views — for cinema and live-event seating, meeting allocation, exhibitions and other spatial layouts.") }}</p>
        <div class="ve-actions">
          <a class="ve-primary" :href="withBase('/guide/getting-started')">{{ t("开始使用", "Get started") }}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></a>
          <a class="ve-secondary" :href="withBase('/playground/')" target="_self">{{ t("探索演示", "Explore demos") }}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 9 7-9 7V5Z"/></svg></a>
        </div>
        <div class="ve-install">
          <code>{{ install }}</code>
          <button type="button" @click="copyInstall" :aria-label="t('复制安装命令', 'Copy install command')">{{ copied ? t("已复制", "Copied") : t("复制", "Copy") }}</button>
        </div>
        <p v-if="copyStatus" class="ve-copy-status" aria-live="polite">{{ copyStatus }}</p>
        <div class="ve-stability-note" role="note">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 9v4m0 4h.01M10.4 4.9 3 18a1.6 1.6 0 0 0 1.4 2.4h15.2A1.6 1.6 0 0 0 21 18L13.6 4.9a1.8 1.8 0 0 0-3.2 0Z"/></svg>
          <div><strong>{{ t("API 尚未稳定", "APIs are not yet stable") }}</strong><p>{{ t("项目处于 0.x 高速迭代与优化阶段，接口和数据契约可能发生不兼容变更。请锁定已验证版本，升级前查阅", "The project is in active 0.x development. APIs and data contracts may introduce breaking changes. Pin a tested version and review the ") }}<a :href="withBase('/guide/migration')">{{ t("迁移说明", "migration guide") }}</a>{{ t("。", " before upgrading.") }}</p></div>
        </div>
        <p class="ve-under-install">{{ t("框架无关 · 按需导入 · 可离线部署", "Framework-agnostic · Modular imports · Offline-ready") }}</p>
      </div>
      <VenueHero :key="demoScene" :en="en" :scene="demoScene" @switch-scene="demoScene = $event" />
    </section>

    <div class="ve-architecture">
      <div class="ve-shell ve-architecture-inner">
        <div><strong>Plan</strong><small>{{ t("真实与虚拟元素建模", "Physical & virtual modeling") }}</small></div>
        <svg class="ve-flow-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>
        <div class="ve-document"><strong>VenueDocument</strong><small>{{ t("米制空间、楼层与图层", "Metric space, floors & layers") }}</small></div>
        <svg class="ve-flow-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>
        <div><strong>Viewer / Three / Seating</strong><small>{{ t("二维 / 三维渲染与排座", "2D/3D rendering & seating") }}</small></div>
        <a :href="withBase('/guide/architecture')" class="ve-text-link">{{ t("理解架构", "Architecture") }} <span aria-hidden="true">→</span></a>
      </div>
    </div>

    <section class="ve-shell ve-section ve-position" aria-labelledby="ve-capabilities">
      <div class="ve-position-intro">
        <h2 id="ve-capabilities">{{ t("一套空间模型，多种场馆体验。", "One spatial model. Many venue experiences.") }}</h2>
        <p>{{ t("从真实场地的几何到运行期业务标记，统一空间身份与坐标，让各类视图和场景共用一份空间事实。", "From physical geometry to runtime business annotations, shared identities and coordinates connect every view to the same spatial facts.") }}</p>
        <a :href="withBase('/guide/overview')" class="ve-text-link">{{ t("了解 SDK 定位与能力", "Explore the engine's scope") }} <span aria-hidden="true">→</span></a>
      </div>
      <div class="ve-capability-list">
        <a :href="withBase('/model')"><strong>{{ t("空间建模", "Spatial modeling") }}</strong><span>{{ t("房间、楼层、区域、舞台、桌椅和自定义对象", "Rooms, floors, zones, stages, furniture and custom objects") }}</span><span aria-hidden="true">→</span></a>
        <a :href="withBase('/guide/label-design')"><strong>{{ t("分层渲染", "Layered rendering") }}</strong><span>{{ t("实体层、二维世界层与屏幕层、标注和动态业务状态", "Entity layers, 2D world and screen layers, annotations and live states") }}</span><span aria-hidden="true">→</span></a>
        <a :href="withBase('/guide/sync-2d-3d')"><strong>{{ t("2D / 3D 协同", "2D / 3D views") }}</strong><span>{{ t("共享米制坐标、稳定 ID、确认状态及定位能力", "Shared metric coordinates, stable IDs, confirmed state and focus") }}</span><span aria-hidden="true">→</span></a>
        <a :href="withBase('/guide/editing')"><strong>{{ t("空间编辑与交互", "Spatial editing & interaction") }}</strong><span>{{ t("编辑、缩放、拾取、查询、吸附与布局检查", "Edit, zoom, pick, query, snap and validate layouts") }}</span><span aria-hidden="true">→</span></a>
        <a :href="withBase('/guide/seating')"><strong>{{ t("智能排座", "Seating allocation") }}</strong><span>{{ t("约束求解、预览复验、连座推荐与人员查座", "Constraint solving, preview validation, adjacent seats and lookup") }}</span><span aria-hidden="true">→</span></a>
      </div>
    </section>

    <section class="ve-shell ve-section ve-priorities" aria-labelledby="ve-priorities">
      <div class="ve-section-head"><div><h2 id="ve-priorities">{{ t("多元应用场景。", "Spatial applications.") }}</h2><p>{{ t("以通用空间引擎为基础，重点深化演出选座与会务排座，并延伸至无座位的场馆搭建与空间展示。", "Build on the general spatial engine; focus on live-event seat selection and meeting allocation, while enabling non-seating venue layout and visualization.") }}</p></div></div>
      <div class="ve-priority-grid">
        <article class="ve-priority">
          <div class="ve-priority-visual theatre-visual" aria-hidden="true"><svg viewBox="0 0 320 120" fill="none"><path d="M112 20h96" stroke="currentColor" stroke-width="8" stroke-linecap="round"/><g fill="currentColor"><circle v-for="i in 120" :key="i" :cx="57+(i-1)%20*10.8" :cy="40+Math.floor((i-1)/20)*12+Math.abs((i-1)%20-9.5)*1.1" r="3.5" :opacity="i%11===0?.27:.8"/></g></svg></div>
          <div><span class="ve-priority-label">{{ t("重点打磨", "Core focus") }}</span><h3>{{ t("影院与演出场馆", "Cinema & live events") }}</h3><p>{{ t("扇形、直排与多区域座位图；高性能浏览、选座、连座推荐及场次售控状态展示。", "Fan-shaped and straight seat rows, multizone maps, high-performance browsing, seat selection, adjacency and inventory visualization.") }}</p><a :href="withBase('/guide/show')" class="ve-text-link">{{ t("演出选座接入案例", "Seat selection integration") }} <span aria-hidden="true">→</span></a></div>
        </article>
        <article class="ve-priority">
          <div class="ve-priority-visual meeting-visual" aria-hidden="true"><svg viewBox="0 0 320 120" fill="none" stroke="currentColor"><path d="M116 14h88" stroke-width="7" stroke-linecap="round"/><g v-for="i in 8" :key="i" :transform="'translate('+(70+(i-1)%4*60)+' '+(48+Math.floor((i-1)/4)*42)+')'"><circle r="12" stroke-width="1.8"/><g fill="currentColor"><circle v-for="j in 6" :key="j" :cx="17*Math.cos(j*Math.PI/3)" :cy="17*Math.sin(j*Math.PI/3)" r="2.6" stroke="none"/></g></g></svg></div>
          <div><span class="ve-priority-label">{{ t("重点打磨", "Core focus") }}</span><h3>{{ t("会务与会议场馆", "Meetings & conferences") }}</h3><p>{{ t("剧院式、课桌式、圆桌等混合布局；人员分配、约束排座、手动调整和现场查座。", "Mixed theater, classroom and round-table layouts; attendee allocation, constrained seating, manual adjustment and onsite lookup.") }}</p><a :href="withBase('/guide/meeting-case')" class="ve-text-link">{{ t("会务排座接入案例", "Meeting allocation integration") }} <span aria-hidden="true">→</span></a></div>
        </article>
        <article class="ve-priority">
          <div class="ve-priority-visual exhibition-visual" aria-hidden="true"><svg viewBox="0 0 320 120" fill="none" stroke="currentColor"><rect x="47" y="11" width="226" height="98" rx="4" stroke-width="1.6"/><path d="M160 15v90" stroke-width="2" stroke-dasharray="5 5"/><g fill="currentColor" stroke="none"><rect v-for="i in 12" :key="i" :x="[73,113,183,223][(i-1)%4]" :y="24+Math.floor((i-1)/4)*27" width="24" height="18" rx="2" :opacity="(i-1)%4<2?.65:.9"/></g><path d="M153 98h14M153 22h14" stroke-width="2.5" stroke-linecap="round"/></svg></div>
          <div><span class="ve-priority-label expansion">{{ t("拓展应用", "Extended use") }}</span><h3>{{ t("空间搭建与展示", "Exhibition & spatial layout") }}</h3><p>{{ t("展会展位、展馆展品、展台、通道与多功能空间布置；不依赖座位的编辑、区域标注、二维与三维展示。", "Booths, exhibits, displays, aisles and multipurpose layouts; seat-independent editing, spatial annotations and 2D/3D visualization.") }}</p><a :href="withBase('/guide/exhibition-case')" class="ve-text-link">{{ t("空间搭建接入案例", "Spatial layout integration") }} <span aria-hidden="true">→</span></a></div>
        </article>
      </div>
    </section>

    <section class="ve-shell ve-section" aria-labelledby="ve-explore">
      <div class="ve-section-head">
        <div><h2 id="ve-explore">{{ t("从能力到交互示例。", "From capabilities to live demos.") }}</h2><p>{{ t("每个演示使用 SDK 公开 API 与独立示例数据。", "Every demo is built on public SDK APIs using independent sample data.") }}</p></div>
        <a class="ve-text-link" :href="withBase('/playground/')" target="_self">{{ t("全部 Playground", "All playgrounds") }} <span aria-hidden="true">→</span></a>
      </div>
      <div class="ve-demo-grid">
        <a v-for="demo in demos" :key="demo.kind" class="ve-module" :href="withBase(demo.href)" target="_self">
          <div class="ve-module-art" :class="'art-' + demo.kind" aria-hidden="true">
            <svg v-if="demo.kind === 'viewer'" viewBox="0 0 240 104"><path d="M54 16H186" stroke="currentColor" stroke-width="8" stroke-linecap="round" opacity=".7"/><g fill="currentColor"><circle v-for="i in 90" :key="i" :cx="46 + (i-1)%15*10.5" :cy="35 + Math.floor((i-1)/15)*11" r="3.3" :opacity="i%9===0?.22:.85"/></g></svg>
            <svg v-else-if="demo.kind === 'editor'" viewBox="0 0 240 104" fill="none" stroke="currentColor"><path d="M64 18H176V89H64z" stroke-dasharray="4 4"/><path d="M80 33h80v40H80z" stroke-width="1.5"/><g fill="currentColor"><rect v-for="i in 18" :key="i" :x="88+(i-1)%6*12" :y="39+Math.floor((i-1)/6)*11" width="7" height="7" rx="1"/></g><g fill="#fff"><rect v-for="(p,i) in [[61,15],[173,15],[61,86],[173,86]]" :key="i" :x="p[0]" :y="p[1]" width="6" height="6"/></g></svg>
            <svg v-else-if="demo.kind === 'three'" viewBox="0 0 240 104" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m120 10 83 35-83 46-83-46 83-35Zm-83 35v10l83 43 83-43V45M120 91v7"/><g fill="currentColor" stroke="none"><path v-for="i in 20" :key="i" :d="'M'+(82+(i-1)%5*16-Math.floor((i-1)/5)*9)+' '+(34+(i-1)%5*7+Math.floor((i-1)/5)*7)+'l8 3 -6 4 -8 -3z'"/></g></svg>
            <svg v-else-if="demo.kind === 'seating'" viewBox="0 0 240 104"><g fill="currentColor"><rect v-for="i in 33" :key="i" :x="44+(i-1)%11*14" :y="28+Math.floor((i-1)/11)*17" width="10" height="10" rx="3" :opacity="i>=16&&i<=18?1:i%5===0?.18:.4"/></g><rect x="98" y="41" width="45" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2"/></svg>
            <svg v-else-if="demo.kind === 'sync'" viewBox="0 0 240 104" fill="none" stroke="currentColor" stroke-width="2"><path d="M38 52h164" stroke-dasharray="4 5"/><circle cx="52" cy="52" r="12" fill="currentColor"/><circle cx="97" cy="52" r="12" fill="currentColor" opacity=".7"/><circle cx="142" cy="52" r="12" stroke-dasharray="3 3"/><circle cx="187" cy="52" r="12" fill="currentColor"/><path d="M142 36V22h45v14" stroke-width="1.5"/></svg>
            <svg v-else viewBox="0 0 240 104" fill="none" stroke="currentColor" stroke-width="2"><rect x="45" y="26" width="47" height="47" rx="4"/><rect x="147" y="26" width="47" height="47" rx="4" stroke-dasharray="4 3"/><path d="M99 48h41m-8-7 8 7-8 7M105 72h28"/><path d="M58 50h21m-10-10v20M160 50h21m-10-10v20"/></svg>
            <span>{{ demo.number }}</span>
          </div>
          <div class="ve-module-body"><code>{{ demo.api }}</code><h3>{{ demo.name }}</h3><p>{{ demo.desc }}</p><span class="ve-open">{{ t("打开演示", "Open demo") }} <span aria-hidden="true">→</span></span></div>
        </a>
      </div>
    </section>

    <section class="ve-shell ve-section ve-proof" aria-labelledby="ve-proof-title">
      <div class="ve-proof-copy">
        <h2 id="ve-proof-title">{{ t("让性能有据可查。", "Measure what matters.") }}</h2>
        <p>{{ t("针对大型会场的实际设备测试。观察帧耗时、慢帧、命中检查和导出报告，再根据真实硬件选择渲染配置。", "Test large venues on real devices. Inspect frame times, slow frames, hit checks and export a report before choosing a render configuration.") }}</p>
        <a class="ve-proof-link" :href="withBase('/playground/device.html')" target="_self">{{ t("运行真机性能测试", "Run device benchmark") }} <span aria-hidden="true">→</span></a>
        <a class="ve-proof-notes" :href="withBase('/guide/performance')">{{ t("查看性能与诊断指南", "Performance & diagnostics guide") }}</a>
      </div>
      <div class="ve-measure">
        <div class="ve-measure-top"><span><i></i> Device benchmark</span><span>{{ t("可复现测试", "Reproducible test") }}</span></div>
        <strong>10,000 <small>{{ t("示例座位", "sample seats") }}</small></strong>
        <div class="ve-measure-rows"><div><span>FPS</span><span>{{ t("运行后测量", "Measured on run") }}</span></div><div><span>P95</span><span>{{ t("帧耗时", "Frame time") }}</span></div><div><span>JSON</span><span>{{ t("导出采样报告", "Export samples") }}</span></div></div>
        <p>{{ t("此处展示测试能力，不是性能保证。实际结果取决于设备、场馆与渲染配置。", "These are test capabilities, not performance guarantees. Results depend on device, venue and rendering options.") }}</p>
      </div>
    </section>

    <section class="ve-shell ve-section ve-showcase" aria-labelledby="ve-case-title">
      <div class="ve-case-art" aria-hidden="true"><svg viewBox="0 0 380 200" fill="none"><rect x="18" y="16" width="252" height="166" rx="10" fill="#fff" stroke="#b0c8bd"/><path d="M18 40h252M63 40v142" stroke="#d9e7df"/><rect x="32" y="51" width="17" height="4" rx="2" fill="#75a797"/><rect x="32" y="62" width="17" height="4" rx="2" fill="#d4e2d9"/><rect x="32" y="73" width="17" height="4" rx="2" fill="#d4e2d9"/><path d="M104 62h110" stroke="#315a5b" stroke-width="8" stroke-linecap="round"/><g fill="#67a891"><circle v-for="i in 88" :key="i" :cx="85+(i-1)%11*14" :cy="81+Math.floor((i-1)/11)*11" r="3.6" :opacity="i%11==5?.25:.85"/></g><rect x="280" y="38" width="81" height="147" rx="12" fill="#fff" stroke="#b0c8bd"/><rect x="309" y="46" width="22" height="4" rx="2" fill="#315a5b"/><path d="M294 67h53" stroke="#315a5b" stroke-width="5" stroke-linecap="round"/><g fill="#67a891"><rect v-for="i in 48" :key="i" :x="291+(i-1)%6*10" :y="77+Math.floor((i-1)/6)*9" width="6" height="6" rx="2" :opacity="i%9===0?.25:.85"/></g><rect x="291" y="157" width="59" height="14" rx="4" fill="#347f70"/></svg><span>{{ t("PC 编辑 · 移动端选座（示意）", "PC editor · Mobile selection (illustration)") }}</span></div>
      <div class="ve-case-copy">
        <h2 id="ve-case-title">Easy Events</h2>
        <p>{{ t("开源参考应用，将场馆编辑与移动端选座串成一条完整体验。PC 与 H5 在线演示运行在纯前端 Mock 模式，适合了解 SDK 的真实接入方式。", "An open-source reference application connecting venue editing and mobile seat selection. Its deployed PC and mobile demos use frontend mock data to demonstrate integration patterns.") }}</p>
        <div class="ve-case-links">
          <a href="https://github.com/itagan/easy-events" target="_blank" rel="noopener"><div><strong>{{ t("GitHub 开源仓库", "GitHub repository") }}</strong><span>https://github.com/itagan/easy-events</span></div><span aria-hidden="true">↗</span></a>
          <a href="https://itagan.github.io/easy-events/" target="_blank" rel="noopener"><div><strong>{{ t("PC 座位设计器 · 在线部署", "PC editor · Live demo") }}</strong><span>https://itagan.github.io/easy-events/</span></div><span aria-hidden="true">↗</span></a>
          <a href="https://itagan.github.io/easy-events/h5/" target="_blank" rel="noopener"><div><strong>{{ t("H5 观众选座 · 在线部署", "Mobile seat selection · Live demo") }}</strong><span>https://itagan.github.io/easy-events/h5/</span></div><span aria-hidden="true">↗</span></a>
        </div>
      </div>
    </section>

    <section class="ve-shell ve-section ve-showcase" aria-labelledby="ve-seating-title">
      <div class="ve-case-art" aria-hidden="true">
        <svg viewBox="0 0 380 200" fill="none">
          <rect x="18" y="16" width="252" height="166" rx="10" fill="#fff" stroke="#b0c8bd"/>
          <path d="M18 40h252" stroke="#d9e7df"/>
          <path d="M34 28h32m8 0h20" stroke="#75a797" stroke-width="4" stroke-linecap="round"/>
          <path d="M100 55h88" stroke="#315a5b" stroke-width="8" stroke-linecap="round"/>
          <g v-for="i in 6" :key="i" :transform="`translate(${72+(i-1)%3*72} ${92+Math.floor((i-1)/3)*55})`">
            <circle r="15" fill="#e9f1eb" stroke="#75a797"/>
            <circle v-for="j in 8" :key="j" :transform="`rotate(${45*j})`" cy="-21" r="3.7" :fill="i===3 && j===2 ? '#d88132' : '#579784'"/>
          </g>
          <rect x="280" y="38" width="81" height="147" rx="12" fill="#fff" stroke="#b0c8bd"/>
          <path d="M311 48h19" stroke="#315a5b" stroke-width="4" stroke-linecap="round"/>
          <circle cx="321" cy="97" r="18" fill="#e9f1eb" stroke="#75a797"/>
          <circle v-for="i in 8" :key="i" :transform="`rotate(${45*i} 321 97)`" cx="321" cy="71" :r="i===2 ? 6 : 4" :fill="i===2 ? '#d88132' : '#579784'"/>
          <path d="M294 144h53v-39" stroke="#d88132" stroke-width="2" stroke-dasharray="4 3"/>
          <rect x="291" y="157" width="59" height="14" rx="4" fill="#347f70"/>
        </svg>
        <span>{{ t("会场排座 · 现场查座（示意）", "Table assignments · Seat lookup (illustration)") }}</span>
      </div>
      <div class="ve-case-copy">
        <h2 id="ve-seating-title">{{ t("智能会场排座平台", "Smart Seating Platform") }}</h2>
        <p>{{ t("在管理端搭建会场、设置排座规则并预览分配结果。在手机端查找座位和入场路线。两个静态演示各自使用模拟数据。", "Design the room, set seating rules and preview assignments on desktop. Find a seat and its route on mobile. Each static demo uses its own sample data.") }}</p>
        <div class="ve-case-links">
          <a href="https://github.com/itagan/smart-seating-platform" target="_blank" rel="noopener"><div><strong>{{ t("智能排座 · GitHub 开源仓库", "Smart Seating · GitHub repository") }}</strong><span>https://github.com/itagan/smart-seating-platform</span></div><span aria-hidden="true">↗</span></a>
          <a href="https://itagan.github.io/smart-seating-platform/" target="_blank" rel="noopener"><div><strong>{{ t("PC 会场管理 · 静态演示", "Desktop administration · Static demo") }}</strong><span>https://itagan.github.io/smart-seating-platform/</span></div><span aria-hidden="true">↗</span></a>
          <a href="https://itagan.github.io/smart-seating-platform/h5/" target="_blank" rel="noopener"><div><strong>{{ t("H5 现场查座 · 静态演示", "Mobile seat lookup · Static demo") }}</strong><span>https://itagan.github.io/smart-seating-platform/h5/</span></div><span aria-hidden="true">↗</span></a>
        </div>
      </div>
    </section>

    <section class="ve-shell ve-section ve-resources" aria-labelledby="ve-doc-title">
      <div><h2 id="ve-doc-title">{{ t("为开发者而建。", "Built for developers.") }}</h2><p>{{ t("阅读契约，选择模块，从示例开始。", "Read the contracts, choose modules, and start with working examples.") }} <span v-if="en">Documentation is currently written in Chinese.</span></p></div>
      <div class="ve-resource-list">
        <a v-for="link in links" :key="link.href" :href="withBase(link.href)"><div><strong>{{ link.name }}</strong><small>{{ link.detail }}</small></div><span aria-hidden="true">→</span></a>
      </div>
    </section>
    <section class="ve-shell ve-bottom"><h2>{{ t("构建你的下一个数字场馆。", "Build your next digital venue.") }}</h2><a class="ve-primary" :href="withBase('/guide/getting-started')">{{ t("阅读快速入门", "Read the quick start") }} <span aria-hidden="true">→</span></a><a class="ve-text-link" href="https://github.com/itagan/venue-engine">GitHub <span aria-hidden="true">→</span></a></section>
  </main>
</template>
