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
