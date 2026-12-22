# `venue-engine@0.13` 迭代开发计划

> **基线**：`venue-engine` `main` @ `a6b5b7b`（`0.12.0-alpha.0` + `0.13-prep`）
> **输入来源**：
> - `smart-seating-platform` 接入反馈（`docs/feedback-smart-seating-platform-0.13.md`）
> - `easy-events` 0.12 审计与接入反馈（`easy-events/docs/sdk-0.12-audit-and-iteration.md`）
> **核心原则**：保持 SDK 彻底业务无关（严禁引入会务/演出/票务/RBAC/具体文案耦合），优先解决双下游共同暴露的底座缺口、API 易用性缺陷与工程打包可靠性，再推进高复用扩展能力。

---

## 1. 迭代范围总览（按优先级）

| 阶段 | 编号 | 任务 | 涉及包 / 路径 | 受益下游 |
|---|---|---|---|---|
| **P0（优先收口）** | **T1** | 修复根入口类型导出、`onTexturePressure` 回调串联、`drawEntity` 文档与一键 `build + pack` | `packages/venue-engine/src/index.ts`、`packages/venue-renderer/src/profiles.ts`、根 `package.json` | 双下游 |
| **P0（核心特性）** | **T2** | 2D 渲染器原生支持渲染 `doc.room` 与 `doc.features` | `packages/venue-renderer/src/viewer.ts`、`viewer-layers.ts`、`viewer-space.ts`、`objects.ts`、`theme.ts` | 双下游（消灭 `boundary` 伪实体） |
| **P1（核心特性）** | **T3** | 编辑画布（`./objects` 与 `./editor`）补齐 `renderHooks.drawEntity` 钩子 | `packages/venue-renderer/src/objects.ts`、`render.ts`、`index.ts` | 双下游（解锁智能排座旧 2D 编辑画布下线） |
| **P1（核心特性）** | **T4** | Viewer / Profiles 新增可选框选（Marquee Select）交互能力 | `packages/venue-renderer/src/viewer.ts`、`profiles.ts`、`pointers.ts`、`viewer-overlays.ts` | `easy-events`（解锁售控台脱离 `createEditor`） |
| **P1（核心特性）** | **T5** | `@itagan/venue-three` 明确并完善 `x-*` 实体的 `assets` 注入槽匹配与覆盖规则 | `packages/venue-three/src/index.ts`、`annotations.ts` | `smart-seating-platform`（及未来 3D 宿主） |
| **P2（按余量评估）** | **T6** | 轻量文档与大场寻路构图体验增强 | `packages/venue-engine/src/routing.ts`、`docs/` | `easy-events` / 双下游 |

> **核实说明（已排除项）**：`feedback-smart-seating-platform-0.13.md` 中 #1 提到的「`createExtensions().begin().finish()` 硬编码 `kind: "stage"` 且拒绝嵌套 `fields`」经源码核实为**旧 `dist/` 导致的误报**，`packages/venue-engine/src/drawing.ts` 已支持 `tool.kind`（默认 `"object"`，支持 `x-*`）及 `isValidExtensionFields(fields)`，无需重复修改。

---

## 2. 详细任务规格与验收标准

### T1：API 细节修复、回调串联与工程打包基建（P0）
1. **根入口补齐类型导出**（`packages/venue-engine/src/index.ts`）：
   - 从 `@itagan/venue-model` 转发导出 `type EntityKind`、`type BuiltinEntityKind`、`type CustomEntityKind`、`type ExtensionPrimitive`、`type ExtensionValue`（与 `./scene` 保持一致）。
2. **`onTexturePressure` 默认串联而非静默覆盖**（`packages/venue-renderer/src/profiles.ts`）：
   - 在 `createSceneViewer` 中，当 `preset` 为 `"performance"` 或 `"meeting"` 时，即使宿主传入自定义 `onTexturePressure`（例如上报监控埋点），默认也应**先执行 `viewer.trimCaches()` 再通知宿主回调**。
   - 新增可选配置 `autoTrimOnPressure?: boolean`（`performance`/`meeting` 下默认 `true`，其他预设默认 `false`），允许宿主显式设为 `false` 来完全接管裁剪策略。
   - 更新 `tests/vitest/profiles.test.ts` 覆盖「预设 + 自定义回调仍自动 trim」及「`autoTrimOnPressure: false` 关闭自动 trim」两种场景。
3. **补齐 JSDoc 示例**：
   - 在 `SceneViewerOptions` / `createSceneViewer` JSDoc 中明确写出 `renderHooks: { drawEntity }` 的用法示例，同时在 `validateVenueDocument` 注释中明确「返回首个错误消息字符串或 `undefined`，不抛异常」。
4. **三包一键 `build + pack` 脚本**（根 `package.json` + `scripts/`）：
   - 新增脚本（如 `pack:all`），固定先执行全量 `npm run build` 校验 `dist/` 与 `HEAD` 一致，再依次打包 `@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three`（可选输出到指定目录并打印 commit hash + shasum 摘要），从根本上避免下游拿到过期 `dist/`。

### T2：2D 渲染器原生支持渲染 `doc.room` 与 `doc.features`（P0）
- **目标**：让宿主直接把房间边界和分区/入口/出口/通道/障碍写在 `doc.room` 与 `doc.features`（`VenueSpatialFeature`）中，2D 渲染器自动分层绘制，彻底消除双端用 `kind: "boundary"` 伪实体和 `filter(e => e.kind !== 'boundary')` 的胶水代码。
- **设计要求**：
  1. 在 `packages/venue-renderer/src/viewer.ts`、`viewer-layers.ts`、`viewer-space.ts` 及 `theme.ts` 中新增独立的 `room` 与 `features` 渲染层（位于底图/网格之上、实体与座椅之下，且默认不可拾取 `pickable: false` 以不干扰座位/对象点击）。
  2. 支持按 `VenueSpatialFeature.kind`（如 `zone`、`entrance`、`exit`、`corridor`、`obstacle` 等已有模型枚举）提供清晰的中性默认主题样式（填充/描边/虚线），并支持通过主题配置或显隐开关控制（如 `showRoom?: boolean`、`showFeatures?: boolean` 或 `setLayerVisibility`）。
  3. 确认 `projectLabels` 与 `focusBounds` 在原生 `room` / `features` 存在时行为一致，不破坏万席场馆性能预算（`npm run test:budgets`）。
  4. 同步在 `objects.ts`（`mountObjectEditor`）支持只读展示 `doc.room` 与 `doc.features`（可选开关，默认开启或跟随文档）。
- **验收标准**：新增 Vitest + 浏览器渲染测试（含 `viewer-e2e` 覆盖），验证无 `boundary` 伪实体时 `doc.room` 与各类型 `doc.features` 正确绘制且不影响拾取与 `checkClearance` / `findRoute`。

### T3：编辑画布补齐 `renderHooks.drawEntity`（P1）
- **目标**：让 `@itagan/venue-engine/objects`（`mountObjectEditor`）与 `./viewer` / `./profiles` 共享同一套 `renderHooks.drawEntity` 自定义绘制契约，解除 `smart-seating-platform` 下线旧 2D 编辑画布的阻塞（同时为 `easy-events` `./editor` 扩展留出一致签名）。
- **设计要求**：
  1. 在 `packages/venue-renderer/src/objects.ts` 接入 `renderHooks?: { drawEntity?: ... }`，签名与 `viewer.ts` 中的 `ViewerRenderHooks["drawEntity"]` 保持完全同构（避免宿主为查看器与编辑器写两套绘制函数）。
  2. 确认自定义绘制后的实体在拖拽、旋转、缩放手柄（`editor-handles.ts`）、选中高亮、框选和坐标拾取下表现一致；若 `drawEntity` 返回 `false` 或未处理该实体，回退到 SDK 默认绘制。
  3. 同步评估 `./editor`（`packages/venue-renderer/src/index.ts` / `render.ts`）是否可低成本透传同一 `drawEntity` 钩子；若改动隔离干净则一并补齐，否则记录清晰的接口预留。
- **验收标准**：新增单测与 E2E 测试，覆盖 `x-*` 自定义实体在 `mountObjectEditor` 中的自定义绘制、选中与拖拽编辑。

### T4：Viewer / Profiles 新增可选框选（Marquee Select）（P1）
- **目标**：使只读高性能查看器（`createSceneViewer` / `createPixiViewer`）支持可选的矩形框选模式，让 `easy-events` 售控台这类「看图 + 批量圈选座位 + 增量染色」场景彻底迁移到 `createSceneViewer` + `patchSeatStates`，不再被迫使用重型 `createEditor`。
- **设计要求**：
  1. 新增显式开启的交互模式选项（例如 `marquee?: { enabled?: boolean; modifier?: "shift" | "none"; ... }` 或通过方法切换平移/框选模式，默认关闭，**零破坏现有平移/缩放/点击行为**）。
  2. 框选过程中在 `viewer-overlays.ts` 绘制轻量化半透明选框，松手后通过空间索引高效筛选当前楼层可见且未禁用（或按配置返回全部可见）的座位 ID 集合，通过回调（如 `onMarqueeSelect(seatIds, event)`）通知宿主。
  3. 注意与 `pointers.ts` 的 `click` 提交通道互斥：发生有效框选拖拽后不得误触发末尾的 `click` 单点拾取。
- **验收标准**：新增 `tests/vitest/pointers.test.ts` 与 `viewer` 框选单测，验证万席场景下框选查询耗时稳定、与点击/平移无冲突。

### T5：`@itagan/venue-three` 完善 `x-*` 实体 `assets` 注入槽匹配规则（P1）
- **目标**：让宿主能干净地为 `x-screen`、`x-podium`、`x-av-desk` 等自定义实体注册 3D 工厂，同时保持 `@itagan/venue-three` 核心轻薄无业务耦合。
- **设计要求**：
  1. 梳理并明确 `packages/venue-three/src/index.ts` 中 `assets` 注册表对 `entity.kind`（含 `x-*`）及 `entity.appearance?.objectType` / `entity.extension?.type` 的优先级匹配与降级规则（例如：精确 `kind` → `extension.type` → 默认方块/圆柱降级）。
  2. 确保注入的自定义 3D 网格在 `patch()` 更新、射线拾取（`onPickTarget`）、包围盒计算和 `dispose()` 显存回收下生命周期完整、无泄漏。
  3. **严禁**将特定会务/演出造型（如圆桌桌布、特定讲台/课桌、大屏动态活动标题贴图）硬编码进 `@itagan/venue-three` 核心包；如有需要仅在文档/示例中给出宿主注入范例。
- **验收标准**：新增 `@itagan/venue-three` 单测覆盖 `x-*` 自定义工厂注册、命中优先级、更新与销毁。

### T6：大场寻路构图 Helper 与文档同步（P2，按余量推进）
- 评估在 `packages/venue-engine/src/routing.ts` 提供轻量 helper（例如从 `VenueDocument` + `floorId` 一键提取障碍多边形与 `FloorConnector`，自动排除 `pickable: false` / 虚拟层或支持过滤器），降低双下游拼装 `findRoute` 入参的样板代码。
- 同步更新 `CHANGELOG.md`（`[Unreleased]` 或 `0.13.0-alpha.0`）、`docs/reference/`（运行 `npm run docs:sync`）与升级说明。

---

## 3. 明确不做（保持架构边界）

以下属于宿主业务层能力，**不纳入** `venue-engine@0.13`：
- 具体行业低模资产（宴会圆桌桌布、会议讲台、演出灯光架等）直接内置到核心包；
- 动态活动标题 `CanvasTexture`、业务光影主题调色盘、业务机位编排；
- 票务库存、价格档位、排座业务规则（VIP/避嫌/部门）、RBAC 权限、中文业务文案与服务端持久化。

---

## 4. 验证与交付标准

全部完成后必须通过以下检查：
1. `npm run verify`（含 `typecheck`、`test:unit`、`test:vitest`、`test:pack`、`test:budgets`）
2. `npm run test:viewer-e2e`（如涉及渲染器改动，确保浏览器 E2E 全通）
3. `npm run docs:sync && npm run docs:check`
4. `npm run lint` 与 `npm run format:check`
5. 确认三包 `dist/` 为最新提交编译产物，工作区干净无临时 `.tgz` 残留。
