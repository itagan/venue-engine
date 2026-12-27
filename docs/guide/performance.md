# 高性能调优与 GPU 资源管理指南

本页汇总 0.3 至 0.8 七轮迭代的渲染优化机制、GPU 预算控制、上下文恢复策略以及经过本机采样验证的基准数据。

::: warning 证据边界说明
以下数据均采集自 **macOS arm64、Node 22.22.1、无头 Chrome（含 SwiftShader 软件渲染）和合成场图**，反映 `requestAnimationFrame`（RAF）调度间隔与 WebGL API 调用计数。**尚未在真实低端 Android / iOS 真机上测量物理显存峰值、热降频或触控到屏幕呈现的端到端延迟。**
:::

## 一、核心渲染优化机制

1. **按层空间索引 + 固定上限分块**：大看台详情按座位数与跨度分块（常用 `chunkSize: 128`），用均匀网格预筛可见块，移出视口的块自动释放节点。
2. **总览 / 详情 LOD 分离**：
   - 总览绘制为整层纹理缓存，选中席位在独立图层绘制，**不再重画整座看台的矢量座位**。
   - 紧凑模式对 2,000–150,000 席纯排座额外建立 4 像素筛选网格（10 万席约占用 2.43 MB 类型数组），混合几何保留 8 像素网格。
3. **WebGL 2 分片上传（`upload.ts`）**：
   - 桌面端按 128 × 128 像素网格合并脏矩形，通过 `texSubImage2D` 局部上传并在结束时恢复 GL 状态（像素上传量较整图减少 **99.3%–99.5%**）。
   - 超过 192 个矩形、超过半幅面积、不支持的上下文/格式或调色板变更时回退整图更新。
   - 详情期间最多合并 2,048 个不同席位的总览变更（总览显示态为 256 个）。
4. **直排/曲排行栅格缓存（`row-raster.ts`）**：
   - 按屏幕分辨率生成分块位图，仅更新颜色时复用纹理；单块上限 70,000 像素，紧凑模式总上限 4 Mi 像素、常规模式 6 Mi 像素。
   - 选中席位、特殊排标、超预算或大倍率自动回退矢量绘制。

## 二、`renderProfile` 档位与纹理预算

| 参数 | `quality`（桌面默认） | `compact`（受限设备 / 移动端） |
|---|---|---|
| MSAA 抗锯齿 | 开启 | 关闭 |
| 绘制缓冲上限 | 跟随 DPR | 限制为 CSS 1x |
| 总览纹理长边上限 | 3072 px（约 36 MiB RGBA8） | 1280 px（约 6.25 MiB RGBA8） |
| 行栅格缓存上限 | 6 Mi 像素 | 4 Mi 像素 |
| 详情预绘边距 | 192 px | 96 px |
| 默认纹理告警阈值 | 56 MiB | 20 MiB |

> `renderProfile: "auto"` 在席位 ≥ 10,000 且设备支持触控或内存 ≤ 4 GB 时自动选择 `compact`。估算字节数仅为 RGBA8 基础层，不含 Canvas 副本、帧缓冲、驱动副本及文字图集开销。

## 三、运行时监控、预热与内存回收

```ts
const viewer = createPixiViewer(doc, {
  renderProfile: "auto",
  textureWarningBytes: 24 * 1024 * 1024,
  onTexturePressure: (bytes) => console.warn("估算纹理超阈值:", bytes),
});

// 1. 稳定后的空闲时间预热总览，消除冷回切尖峰
const scheduleWarmup = () => {
  if ("requestIdleCallback" in window) {
    requestIdleCallback(() => viewer.prepareOverview());
  } else {
    setTimeout(() => viewer.prepareOverview(), 240);
  }
};

// 2. 切后台或低内存时释放不可见缓存
document.addEventListener("visibilitychange", () => {
  if (document.hidden) viewer.trimCaches();
});

// 3. 查询诊断状态
const budget = viewer.textureBudget();
console.log(budget.compact, budget.draws, budget.peakBytes, budget.losses, budget.restores);
```

## 四、WebGL 上下文丢失与恢复

```ts
const offLost = viewer.onContextLost(() => {
  // 暂停绘制并取消手势，期间仍接收 select / patchSeatStates
  // 若 2.5s 内未恢复，可降级为纯列表选座并保留购物车
});
const offRestored = viewer.onContextRestored(() => {
  // 已按最新状态重建缓存并完成首帧绘制
});
const offErr = viewer.onRenderError((err) => {
  console.error("渲染异常，请切换降级视图", err);
});
```

## 五、历轮性能实测基准汇总（来自 `reviews/sdk-*-metrics.json`）

### 1. 桌面直排 5 万 / 10 万席持续平移（0.5 轮，640×480）

30 秒连续平移，每 100 ms 更新 100 席（集中/分散交替），共 1,801 帧、300 批。格式：整体 P95 / 更新帧 P95（ms）。

| 席位 | 0.4 同机复测 | 0.5 第 1 轮 | 0.5 第 2 轮 | 0.5 第 3 轮 | 每帧更新 100 席 |
|---|---:|---:|---:|---:|---:|
| 5 万 | 21.4 / 22.7 | 18.2 / 18.5 | 18.1 / 18.7 | 17.9 / 18.7 | 18.2 / 18.2 |
| 10 万 | 21.5 / 22.7 | 18.0 / 18.5 | 18.2 / 18.8 | 17.6 / 17.8 | 17.3 / 17.3 |

### 2. 模拟移动混合曲排场馆（0.8 轮最终包，390×844，DPR 3，SwiftShader）

每帧移动并修改 100 席，连续 30 秒：

| 席位 | 视图 | 首屏 ms | 更新帧 P95 ms | ≥20 ms 帧 / 总帧 | 最慢 ms |
|---:|---|---:|---:|---:|---:|
| 5 万 | 总览 | 69.4 | 17.8 | 1 / 1,799 | 78.9 |
| 5 万 | 详情 | 61.9 | 17.9 | 3 / 1,801 | 22.7 |
| 10 万 | 总览 | 115.4 | 17.6 | 2 / 1,799 | 74.1 |
| 10 万 | 详情 | 119.2 | 17.9 | 9 / 1,801 | 22.7 |

冷热回切与分片上传：

| 席位 | 冷回切 ms | 预热耗时 P95 ms | 含预热回切 P95 ms | 20 批单帧 P95 ms | 上传像素占比 | 最大色阶差 |
|---:|---:|---:|---:|---:|---:|---:|
| 5 万 | 36.9 | 0.2 | 18.6 | 18.5 | 1.82% | 1 |
| 10 万 | 48.4 | 0.2 | 18.1 | 18.6 | 1.96% | 1 |

### 3. 一小时长驻留压力测试（0.8 轮早期构建）

- 10 万席，每分钟轮换总览与详情，每帧修改 100 席，共 **215,680 帧**。
- P95：**18.4 ms**；≥20 ms 帧数：1,329（0.62%）；最慢单帧：189.4 ms。
- 纹理估算峰值：**22.25 MiB**；每分钟 JS 堆采样：79.8–149.7 MB。
- 随后 12 轮挂载/销毁：纹理创建 1,500 次、删除 1,500 次，强制 GC 后 JS 堆稳定在 38.1–38.6 MB。

### 4. 5k / 10k 真实场馆编辑与撤销重建优化（`0.19`）

针对含全量 `seatIds` 与 25% `overrides` 的 5,000 / 10,000 席场馆（Node 22.22.1），`0.19` 通过三项优化消除编辑热路径瓶颈：

1. **O(1) 几何缓存（`createGeometryCache`）**：以标量/引用比对与短数组快照替代每帧 `JSON.stringify`；
2. **历史块级引用对账（`reconcilePlanBlocks`）**：`undo` / `redo` / `cancel` 对未改动分块复用原 `Block` 引用，保住 `WeakMap` 几何缓存与渲染图层节点；
3. **总览延迟按帧失效（`createScene`）**：详情编辑态仅置 `overviewDirty = true`，切回总览态时在 `draw()` 中按帧合并失效一次，且 `beginTransaction().preview()` 跳过快照序列化。

| 场景 / 指标 | `0.18.0-alpha.0` | `0.19.0-alpha.0` | 变化 |
|---|---:|---:|---:|
| **5,000 席** `shapesPerFrameMs` | 0.38 ms | **0.007 ms** | **-98.2%** |
| **5,000 席** `nudgeAndReadMs` | 2.09 ms | **1.15 ms** | **-45.0%** |
| **5,000 席** `undoAndRebuildMs` | 3.89 ms | **2.01 ms** | **-48.3%** |
| **5,000 席** `tx.preview`（60 帧/次） | — | **0.021 ms** | 零快照预览 |
| **10,000 席** `shapesPerFrameMs` | 0.75 ms | **0.002 ms** | **-99.7%** |
| **10,000 席** `nudgeAndReadMs` | 4.17 ms | **2.26 ms** | **-45.8%** |
| **10,000 席** `undoAndRebuildMs` | 6.51 ms | **3.45 ms** | **-47.0%** |
| **10,000 席** `tx.preview`（60 帧/次） | — | **0.030 ms** | 零快照预览 |

## 复现命令

```bash
bash tests/scale.sh   # 桌面 5 万 / 10 万席交替采样、GPU 回读与回收检查
bash tests/mobile.sh  # 模拟移动像素、详情/总览压力与长时测试
bash tests/mixed.sh   # 0.8 混合曲排场馆详情、总览与冷热回切
bash tests/hour.sh    # 1 小时连续轮换压力测试
```

## 交叉引用

- [二维选座查看器开发指南](./viewer)
- [常见问题及故障排查](./troubleshooting)

## 用手机测试当前 SDK

在仓库根目录运行 `npm run device:lan`。脚本构建本地 SDK 和 Playground，只在本机一个局域网 IPv4 地址提供静态文件。手机和电脑连同一个可信 Wi-Fi，打开终端打印的 `/device.html` 地址。电脑需保持唤醒。多网卡时可通过 `DEVICE_HOST` 指定本机私网地址，端口默认 5191，可通过 `DEVICE_PORT` 修改。只重启上次的构建用 `npm run device:preview`，结束按 Ctrl+C。静态服务不提供源码、上传或报告存储。GitHub Pages 部署后也可以从 Playground 顶栏进入真机测试。

1. 使用 Android Chrome、iPhone Safari 和微信内置浏览器分别测试。先关闭省电模式，保持屏幕方向、前台、场馆规模与配置一致。记录机型、系统版本及可感知卡顿。
2. 先跑默认万座四倍率，再选六种规模与四种倍率。先用一轮做冒烟，正式对比使用每组 5 轮。可分别测试平移保留与缩放停稳显示、自动与隐藏，关闭延迟构建作为对照。目标倍率为最小值，报告同时记录实际倍率。每轮重新构建并挂载，浏览器缓存可能跨轮保留。
3. 切换手动录制，点定位或连座，连续双指缩放转单指、拖动、长按、快速点不同座位、取消连座和复位。观察漏选、误取消、长按后的多余点击及数字闪烁。每次最多 60 秒，静止等待也会进入统计。稳定性测试另行执行 20 次挂载销毁。
4. 点导出报告下载 JSON。微信等浏览器若限制下载，使用显示 JSON 并复制。请在刷新或关闭前导出，报告仅在页面内存中保存，包含浏览器标识、设备参数与合成场馆操作记录。切后台或旋转屏幕会使当前轮次失效。导出中带 error 的记录应单独排查并排除出性能统计。

### 如何读报告

- 每轮分为 260 ms 定位动画、完成后 32 帧、往返拖动、连续缩放及缩放停稳后 20 帧。RC.4 随后用 12 帧单向放大至约两倍，再采样 32 帧并检查中心命中。以实际 zoomScale 为准，zoomRecoveryBusy 表示放大停稳窗口末帧仍有绘制回调。记录各阶段的逐帧间隔、绘制回调数、FPS、P50/P95/P99、最大值及超过 16.7/33.3/50/100 ms 的帧数。不要把各轮峰值的中位数当作所有帧的最大值。画布上方的场馆规模和渲染后端为当前实例，下方的帧数据在本轮结束后更新。
- `firstTargetEntityPaintMs` 是定位完成后目标实体首次出现座位绘制回调的时间，实体内可能有多个分块。`lastObservedPaintMs` 是 32 帧窗口内最后一次座位绘制回调的时间。无对应绘制为 null。窗口末帧仍有绘制时 `recoveryWindowBusy` 为 true。两者均不能证明具体座号已经上屏。中心几何命中通过 `hitMatches` 单独校验。
- RC.4 的 focusTiming 以请求定位为时间零点，单位为毫秒。animationRafMs 是动画采样帧的浏览器时间戳，animationCallbackMs 是采样回调执行时刻，completeMs 是相机定位完成时刻。viewportRenderedMs 记录定位和恢复期间视口变更通知的时刻，通知发生在渲染提交之后，无视口变更的补绘不会触发。firstPaintMs 是定位完成后首次非空座位分块绘制回调时刻。结合逐帧间隔复核异常，不可据此断定 GPU 呈现时刻或卡顿原因。
- RC.5 自动测试的拖动、往返缩放、单向放大及两个停稳阶段增加逐帧 `timing`，时间均相对定位请求。actionEndMs 为操作返回时间，rafMs 和 callbackMs 分别为浏览器帧时间戳和实际采样时刻。firstPaintMs、lastPaintMs 只统计非空分块，viewportRenderedMs 只记录视口通知，未发生对应事件时为 null。renderPasses 统计这段时间内 Viewer 完成的绘制次数。只切换已缓存座号的可见性也会渲染，此时 paintCalls 可以为零。请检查停稳整个窗口的帧间隔，避免仅关注固定帧序号。
- 纹理峰值是 SDK 估算值。画布无残留不能排除所有内存泄漏。自动操作通过 SDK API 驱动，真实触控误选等问题请在手动录制及实际应用中复核。
- 已构建后在 `apps/playground` 执行 `node device-test.mjs --full` 可用 Chrome 移动模拟回归全矩阵、触控、销毁、取消和导出流程。浏览器模拟结果需与实测报告分开。
