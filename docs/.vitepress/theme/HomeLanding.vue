<script setup lang="ts">
import { computed, ref } from "vue";
import { useData, withBase } from "vitepress";
import sdk from "../../../packages/venue-engine/package.json";
import VenueHero from "./VenueHero.vue";

const { lang } = useData();
const en = computed(() => lang.value.startsWith("en"));
const t = (zh: string, english: string) => en.value ? english : zh;
const install = `npm install -E @itagan/venue-engine@${sdk.version} 'pixi.js@>=8.14.0 <9'`;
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
        <div class="ve-version"><span></span> v{{ sdk.version }} <span class="ve-version-divider"></span> TypeScript · MIT</div>
        <h1 id="ve-title">{{ t("让复杂会场，", "Build venues.") }}<br><em>{{ t("成为可交互的空间。", "Make space interactive.") }}</em></h1>
        <p class="ve-lead">{{ t("Venue Engine 是面向场馆、座位与空间编排的开源 SDK。从布局建模到二维选座、三维协同和约束排座，在你的应用中构建完整的会场体验。", "Venue Engine is an open-source SDK for venues, seating and spatial workflows. Model layouts, render interactive seat maps, connect 2D and 3D views, and build constrained seating workflows in your own app.") }}</p>
        <div class="ve-actions">
          <a class="ve-primary" :href="withBase('/guide/getting-started')">{{ t("开始使用", "Get started") }}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></a>
          <a class="ve-secondary" :href="withBase('/playground/')" target="_self">{{ t("探索演示", "Explore demos") }}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 9 7-9 7V5Z"/></svg></a>
        </div>
        <div class="ve-install">
          <code>{{ install }}</code>
          <button type="button" @click="copyInstall" :aria-label="t('复制安装命令', 'Copy install command')">{{ copied ? t("已复制", "Copied") : t("复制", "Copy") }}</button>
        </div>
        <p v-if="copyStatus" class="ve-copy-status" aria-live="polite">{{ copyStatus }}</p>
        <p class="ve-under-install">{{ t("框架无关 · 按需导入 · 可离线部署", "Framework-agnostic · Modular imports · Offline-ready") }}</p>
      </div>
      <VenueHero :en="en" />
    </section>

    <div class="ve-architecture">
      <div class="ve-shell ve-architecture-inner">
        <div><strong>Plan</strong><small>{{ t("建模与编辑", "Model & edit") }}</small></div>
        <svg class="ve-flow-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>
        <div class="ve-document"><strong>VenueDocument</strong><small>{{ t("统一空间文档", "Shared spatial document") }}</small></div>
        <svg class="ve-flow-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>
        <div><strong>Viewer / Three / Seating</strong><small>{{ t("渲染、交互和分配", "Render, interact, allocate") }}</small></div>
        <a :href="withBase('/guide/architecture')" class="ve-text-link">{{ t("理解架构", "Architecture") }} <span aria-hidden="true">→</span></a>
      </div>
    </div>

    <section class="ve-shell ve-section" aria-labelledby="ve-explore">
      <div class="ve-section-head">
        <div><h2 id="ve-explore">{{ t("先体验，再接入。", "Experience it. Then integrate.") }}</h2><p>{{ t("每个演示使用 SDK 公开 API 与独立示例数据。", "Every demo is built on public SDK APIs using independent sample data.") }}</p></div>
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
        <p>{{ t("开源参考应用，将场馆编辑与移动端选座串成一条完整体验。在线演示使用模拟数据，适合了解真实接入方式。", "An open-source reference application connecting venue editing and mobile seat selection. Its online demo uses mock data to demonstrate integration patterns.") }}</p>
        <div class="ve-case-links">
          <a class="ve-secondary" href="https://itagan.github.io/easy-events/" target="_blank" rel="noopener">{{ t("PC 编辑器", "PC editor") }}</a>
          <a class="ve-secondary" href="https://itagan.github.io/easy-events/h5/" target="_blank" rel="noopener">{{ t("H5 选座", "Mobile seat selection") }}</a>
          <a class="ve-text-link" href="https://github.com/itagan/easy-events">{{ t("源码", "Source") }} <span aria-hidden="true">→</span></a>
        </div>
      </div>
    </section>

    <section class="ve-shell ve-section ve-resources" aria-labelledby="ve-doc-title">
      <div><h2 id="ve-doc-title">{{ t("为开发者而建。", "Built for developers.") }}</h2><p>{{ t("阅读契约，选择模块，从示例开始。", "Read the contracts, choose modules, and start with working examples.") }} <span v-if="en">Documentation is currently written in Chinese.</span></p></div>
      <div class="ve-resource-list">
        <a v-for="link in links" :key="link.href" :href="withBase(link.href)"><div><strong>{{ link.name }}</strong><small>{{ link.detail }}</small></div><span aria-hidden="true">→</span></a>
      </div>
    </section>
    <section class="ve-shell ve-bottom"><h2>{{ t("构建你的下一张场馆图。", "Build your next venue.") }}</h2><a class="ve-primary" :href="withBase('/guide/getting-started')">{{ t("阅读快速入门", "Read the quick start") }} <span aria-hidden="true">→</span></a><a class="ve-text-link" href="https://github.com/itagan/venue-engine">GitHub <span aria-hidden="true">→</span></a></section>
  </main>
</template>
