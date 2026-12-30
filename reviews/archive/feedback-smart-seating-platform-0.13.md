# 来自 `smart-seating-platform` 的 `venue-engine@0.12` 接入反馈与 `0.13` 迭代建议

> **来源项目**：`smart-seating-platform`（分支 `docs/sdk-0.12-audit-plan`，基线 `3e3355d`）
> **验证 SDK 基线**：`venue-engine` `main` @ `a6b5b7b`（`0.12.0-alpha.0` + `0.13-prep`）
> **日期**：2026-12-22
> **目标**：沉淀真实宿主项目直切升级 `0.12` 后暴露的缺陷、API 易用性痛点与通用底座能力缺口，作为 `venue-engine@0.13` 迭代参考。

---

## 1. 接入概况与验证结果

`smart-seating-platform` 已按「不保留历史兼容」原则完成向 `a6b5b7b` 的直切升级：

- **双端验证全通**：
  - `apps/admin-web`：`check`（0 错误）、`test`（56 files / 307 tests passed）、`build`、`build:pixi`
  - `apps/h5-web`：`check`（0 错误）、`test`（6 files / 17 tests passed）、`build`
- **已验证生效的 `a6b5b7b` 特性**：
  - `createSceneViewer({ preset: 'meeting' })` 内置 `cacheBudget`（4MB / 12MB / 2MB）与默认 `onTexturePressure -> trimCaches()`，宿主侧已删除重复硬编码样板。
  - `checkClearance` 2D 零高度元素与 2D/3D 同层混排不漏判，宿主已补充回归单测。
  - `@itagan/venue-engine/routing`（`findRoute`）已成功接入 H5 入场引导线避障折线。
  - `x-*` 自定义设备实体在 2D（`renderHooks.drawEntity`）与 3D（`@itagan/venue-three` 默认降级渲染）均运行正常。
- **已彻底删除的宿主旧实现**（`22 files changed, +586 / -1866`）：
  - `apps/h5-web/src/components/H5Canvas2D.vue`（1,039 行）及 `canvas2dMode` 切换/回退分支。
  - `apps/admin-web/src/venue/venue-three-engine.ts`（`VenueThreeEngine`，499 行）及 `threeRenderer` 切换开关。
  - 双端桥接层 `schemaVersion: 1` 构造与 `migrateVenueDocument` 兜底。
  - H5 端重复硬编码的 `cacheBudget` 与 `onTexturePressure -> trimCaches()` 样板。

---

## 2. 真实 Bug 与 API 易用性问题（建议优先修复）

| # | 问题 | 涉及模块 / API | 复现与现象 | 当前宿主绕过 | 建议修复方向 |
|---|---|---|---|---|---|
| 1 | ~~`createExtensions().begin().finish()` 与 0.12 的 `x-*` 及嵌套 `extension.fields` 规范不一致~~（**已核实为旧 `dist/` 导致的误报，见 #5**） | `@itagan/venue-engine/scene`（`createExtensions` / `drawing.ts`） | 源码 `packages/venue-engine/src/drawing.ts` 已支持 `tool.kind`（含 `x-*`，默认 `"object"`）并调用 `isValidExtensionFields(fields)`；此前系读取未重编的旧 `dist/scene.js` 所致 | — | 无需改源码，通过 #5 补齐 `build + pack` 流程根治 |
| 2 | **`EntityKind` 未从根入口 `@itagan/venue-engine` 导出** | `@itagan/venue-engine`（`index.d.ts`）vs `./scene` | 从 `@itagan/venue-engine` 导入 `type EntityKind` 触发 `TS2459: Module '"@itagan/venue-engine"' declares 'EntityKind' locally, but it is not exported` | 改从 `@itagan/venue-engine/scene` 导入 `EntityKind` | 在根入口统一导出 `EntityKind`、`BuiltinEntityKind`、`CustomEntityKind` 等文档基础类型 |
| 3 | **传入自定义 `onTexturePressure` 会覆盖而非串联预设默认的 `trimCaches()`** | `@itagan/venue-engine/profiles`（`createSceneViewer`） | 仅在 `(preset === "performance" || preset === "meeting") && !options.onTexturePressure` 时自动触发 `viewer.trimCaches()`；若宿主仅为了上报埋点而传回调，会意外丢失自动裁剪 | 当前不再传自定义 `onTexturePressure`，直接使用预设默认策略 | 预设下先执行默认 `trimCaches()` 再通知宿主回调（或新增 `autoTrimOnPressure?: boolean`，默认 `true`），并写清 JSDoc |
| 4 | **`SceneViewerOptions` 中 `drawEntity` 挂载路径易混淆** | `./profiles`、`./viewer`（`ViewerRenderHooks`） | `drawEntity` 位于 `renderHooks.drawEntity`，而非顶层选项（顶层传参报 `TS2353`） | 改用 `renderHooks: { drawEntity }` | 在 JSDoc 与升级指南中给出显式示例：`createSceneViewer(doc, { renderHooks: { drawEntity } })` |
| 5 | **本地 `dist/` 可能滞后于仓库 `HEAD`** | 打包/发包流程 | 本轮 `venue-engine` 处于 `a6b5b7b`（11:50），但 `dist/` 残留 11:20 的旧构建产物 | 宿主侧先重跑 `npm run build` 再 `npm pack`（产物 shasum 变更已确认生效） | 提供一键 `build + pack` 脚本（确保 `dist` 与 `HEAD` 同步），或规范 npm prerelease 发包 |

---

## 3. 面向 `venue-engine@0.13+` 的通用底座需求

| 优先级 | 需求项 | 宿主现状与痛点 | 建议 SDK 抽象方向 |
|---|---|---|---|
| **P0** | **2D 渲染器原生支持渲染 `doc.room` 与 `doc.features`** | 双端桥接层被迫重复插入 `kind: 'boundary'` + `spatial: { pickable: false }` 伪实体来模拟房间外框与分区/入口/出口/通道；下游 `meeting-sdk-space.ts`、`venue-routing.ts`、`H5SdkCanvas2D.vue` 又不得不处处 `filter(e => e.kind !== 'boundary')` 反向剔除 | 在 2D Viewer/Objects 中按 `doc.room` 与 `doc.features`（`zone`/`entrance`/`exit`/`corridor`/`obstacle`）原生分层渲染与标签投影，并提供显隐控制，让宿主彻底删除 `boundary` 伪实体与配套过滤胶水 |
| **P1** | **`@itagan/venue-engine/objects` 编辑画布补齐 `renderHooks.drawEntity`** | 0.12 仅在 `./viewer` 与 `./profiles` 提供 `drawEntity`；管理端 2D 编辑画布（`VenuePixiCanvas.vue`）无法差异化绘制 `x-*` 设备（`x-screen` / `x-podium` / `x-av-desk` / `x-camera` / `x-reception` 等），导致旧 2D 编辑画布（`ProductionVenue.vue` / `VenueRoomCanvas.vue`）暂无法下线 | 在 `mountObjectEditor` 中提供与 `viewer` 同构的 `renderHooks.drawEntity`（及可选只读 `doc.features` 层绘制） |
| **P1** | **`@itagan/venue-three` 明确 `x-*` 定制工厂与通用低模预设** | `x-screen`、`x-podium`、`x-av-desk` 等在 3D 中目前均降级为默认方块/圆柱，缺乏可复用的通用低模工厂 | 明确 `assets` 注入槽对 `x-*` 类型的匹配/覆盖规则；评估沉淀无业务语义的通用低模工厂（圆桌桌布+椅背、讲台、课桌、屏幕支架等） |
| **P2** | **完善三包版本对齐与发布校验机制** | 下游长期依赖手工打包的 `.sdk-local/*.tgz`，易产生多仓库版本漂移或过期产物 | 提供三包一键构建打包脚本（带 commit/版本摘要），或规划 npm prerelease 发包 |

---

## 4. 边界说明（无需纳入 SDK，永久保留在宿主）

以下均属纯会务业务逻辑，建议继续留在应用层，不与 SDK 耦合：

- 3D 大屏动态活动标题 `CanvasTexture` 绘制（`syncScreens`）与三套光影氛围主题（`THREE_THEME_PALETTES`）。
- 业务机位编排（`stage` / `eye` / `selected` / `room`）。
- 图例筛选与置灰语义、VIP/部门/人员信息、换座流程、RBAC 权限、中文 UI 文案与后端 REST/MySQL 持久化。

---

## 5. 下游对照：已用 `0.12` 替代的模块（仅供参考）

| 旧实现 | 替代的 SDK 能力 | 状态 |
|---|---|---|
| `H5Canvas2D.vue` + `canvas2dMode` 开关 | `H5SdkCanvas2D.vue` + `createSceneViewer({ preset: 'meeting', renderHooks: { drawEntity } })` | 已删除 |
| `venue-three-engine.ts`（`VenueThreeEngine`）+ `threeRenderer` 开关 | `SdkThreeEngine` + `@itagan/venue-three` | 已删除 |
| `schemaVersion: 1` 构造与 `migrateVenueDocument` 兜底 | 直出 `VenueDocument` v2 + `x-*` + 嵌套 `extension.fields` | 已删除 |
| 硬编码 `cacheBudget`（4MB/12MB/2MB）与 `onTexturePressure -> trimCaches()` | `createSceneViewer({ preset: 'meeting' })` 内置策略 | 已删除 |
| 直线两点入场引导线 | `@itagan/venue-engine/routing`（`findRoute`）避障折线 | 已替换 |
| `ProductionVenue.vue` / `VenueRoomCanvas.vue` | 等待 `0.13` 补齐 `objects` 编辑画布 `drawEntity` 与 `doc.room` / `doc.features` 原生渲染 | 暂留待收敛 |
