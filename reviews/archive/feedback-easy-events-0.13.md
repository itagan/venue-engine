# `easy-events` 接入 `@itagan/venue-engine@0.13`（`f67d33e`）实测反馈

> **接入基线**：
> - SDK：`/Users/agan/Desktop/events/venue-engine` `main` @ `f67d33e`（通过 `npm run pack:all -- --out <dir>` 打包为本地 tarball `itagan-venue-engine-0.12.0-alpha.0-f67d33e.tgz`）
> - 宿主：`easy-events` 分支 `feat/sdk-0.13-integration`（基线 `main` @ `13062b8`）

---

## 1. 已验证闭环的 0.13 能力

| 能力 | 宿主落地位置 | 实测结论 |
|---|---|---|
| **只读 Viewer 可选框选（`marquee` / `setMarquee` / `onMarqueeSelect`）** | `apps/pc/src/tickets/Control/Control.vue`、`apps/pc/src/tickets/useStock.ts` | 售控台已彻底移除 `createEditor` 私有副本、`createScene`、`paintStock`（覆写 `Plan.overrides`）和全量 `scene.redraw()`，改用只读 `createSceneViewer` + `diffSeatStates` + `patchSeatStates` 增量染色 + `marquee: { enabled: true, modifier: "none" }` 原生框选。`apps/pc/tests/stock.mjs` 与全量 PC Playwright 回归零失败。 |
| **`createSceneViewer({ preset: "performance" })` 内置显存预算与自动压降** | `apps/h5/src/map/pixi.ts`、`apps/pc/src/tickets/Buyer/useBuyerViewer.ts`、`config/viewer-budget.ts`、`apps/h5/tests/bench.mjs` | 已删除宿主重复硬编码的 `4MB / 12MB / 2MB` `cacheBudget` 与 `onTexturePressure -> trimCaches()` 回调样板。`bench.mjs` 直接断言默认 `limits`（`4MB / 12MB / 2MB`）全通；60,000 席实测 `overviewBytes = 974,848 B`、`mountMs = 59.8 ms`、`patchMs = 1.6 ms`、`20x mount/destroy leftover canvases = 0`。 |
| **`checkClearance` 2D 零高度元素与 2D/3D 混排修复** | `apps/pc/src/tickets/preflight.ts` | 已移除 `topY <= baseY` 补 1m 虚拟高度的临时规避代码，直接传递 `toSpatialVolumes(doc.entities)`。`tests/venue-baseline.mjs` 净距断言通过。 |
| **`doc.room` 与 `doc.features` 原生 2D 分层渲染** | `apps/scenarios/meeting.ts`、`tests/meeting.mjs` | 已升级为直出 `schemaVersion: 2` 文档，使用原生 `doc.room` 与 `doc.features`（`role` 映射为 `zone / obstacle / corridor / entrance / exit / boundary`），彻底移除 `kind: "boundary"` 伪实体。 |
| **`bindPointers` 改为在 `click` 提交拾取** | `apps/h5/src/components/TicketSheet/TicketSheet.vue` | 移除了 `13062b8` 为防 `pointerup` 后尾随 `click` 误关弹层而添加的 `250ms` `overlayTimer` hack，`npm run test:h5`（含 E2E）零穿透回归。 |

---

## 2. 本轮评估暂未直接落地的 0.13 能力

| 能力 | 所属层级 | 评估结论 |
|---|---|---|
| **编辑侧/查看侧同构 `renderHooks.drawEntity`**（`./editor` 与 `./profiles`） | 通用底座 | 类型与签名核实已同构，可复用同一套绘制函数。当前 `easy-events` 的 `Plan` 模型尚未引入 `x-*` 自定义舞台/设施类型（如 T 台、FOH、VIP 卡座），待产品明确自定义设施建模后接入。 |
| **`extractRoutingLayout(doc, floorId, options)`**（`@itagan/venue-engine/routing`） | 通用底座 | 接口已可按楼层提取 `obstacles`、`corridors`、`connectors`。当前 `easy-events` 尚未上线「检票口 → 座位」入场导览 UI，且 `Plan` 数据暂未录入 `FloorConnector` / `entrance` 空间要素；待导览功能排期后接入并配合 `setRouteOverlays` 绘制。 |

---

## 3. 新发现的 SDK 建议与后续跟踪项（区分通用底座与业务层）

### 3.1 通用底座建议（归属 `venue-engine`）
1. **版本号标识对齐（低优）**：`f67d33e` 已合入 `0.13` 迭代，但 `packages/venue-engine/package.json` 的 `version` 字段仍为 `0.12.0-alpha.0`。建议正式发布或打 snapshot tarball 前 bump 至 `0.13.0-alpha.0`（或带 commit 元数据的预发布版本），避免宿主 `package.json` 与 lockfile 中难以仅凭版本号区分 `0.12` 与 `0.13` 基线。
2. **选区包围盒聚焦 Helper（低优，体验增强）**：从 `createEditor` + `createScene` 迁移至只读 `createSceneViewer` 后，售控台仍需宿主手工遍历 `ids`、调用 `viewer.getSeat(id)` 计算 `{ minX, maxX, minZ, maxZ }` 再调用 `viewer.focusBounds(...)`（`Control.vue` 中的 `focusSelection`）。若 `Viewer` 内置可选的 `focusSelection(options?)` 或 `focusSeats(ids, options?)`（基于当前 `selection` 或传入 ID 集合），可进一步减少宿主样板代码。
3. **`Plan` 与 `VenueDocument` v2 的长期演进边界（中优，沿用 0.12 反馈）**：`easy-events` 全仓仍有 14 处 `toVenueDocument(plan)` 调用（编辑、前检、售控、Server 入库、H5 导出）。建议在文档或 API 中明确 `Plan` 是否作为演出编排专用域模型长期保留，以及是否需要增量同步适配器。

### 3.2 演出业务层待办（归属 `easy-events`，不要求 SDK 承担）
- `TicketSheet.vue` 已清理 `250ms` 尾随 click 定时守卫；`Seats.vue` 中轮椅/陪同提示弹窗的 `closeOnClickOverlay: false` 属于业务安全确认交互，继续保留。
- `Control.vue` 中状态筛选芯片、预留原因快捷标签、售控价位区过滤、无障碍/配额校验均属演出业务规则，由宿主层维持。
- 后续若需「检票口 → 座位」导览或 T 台/FOH/VIP 卡座自定义绘制，应在 `easy-events` 侧补齐空间要素/扩展实体建模后再接入 SDK 的 `extractRoutingLayout` 与 `drawEntity`。

---

## 4. 全量验证摘要

- `npm run typecheck`（`@ep/scenarios`、`@ep/pc`、`@ep/h5`、`@ep/server`）：通过
- `npm run test:core` / `test:scenarios`（`meeting.mjs`、`venue-baseline.mjs`）/ `test:data` / `test:http` / `test:contract` / `test:server`：全部通过
- `npm run test:h5`（构建 + 单测 + 并发基准 + E2E）：全部通过
- `npm run bench:h5`（500 / 2k / 10k / 30k / 60k 席，断言内置 `4MB / 12MB / 2MB` 预算）：全部通过，20 次 mount/destroy 残留 canvas 为 0
- `npm run test:pc`（构建 + 全部 13 个 Playwright/Node 用例，含 `stock.mjs`、`preflight.mjs`、`performance.mjs`）：全部通过
