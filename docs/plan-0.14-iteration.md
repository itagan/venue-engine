# `venue-engine@0.14` 迭代计划（SDK 优化重构 + 底层能力演进）

> **基线**：`venue-engine` `main` @ `f67d33e`（`0.13` 全部特性已落地并经双下游验证闭环）
> **输入来源**：
> - `smart-seating-platform` 0.13 实测反馈（`docs/feedback-smart-seating-platform-0.14.md`）
> - `easy-events` 0.13 实测反馈（`docs/feedback-easy-events-0.13.md`）
> - 统一参数化文档预研（`docs/rfc-unified-document.md`）
> **核心原则**：严守 SDK 业务无关边界（不引入会务/演出/票务/RBAC/具体行业低模），本轮围绕 **版本治理 + 架构瘦身重构 + 底层模型演进 + 下游收尾阻塞点** 四个维度推进，并确保全部 13 个子路径与 `@itagan/venue-three` 满足 `tests/budgets.mjs` 体积与性能门禁。

---

## 1. 迭代总览（两大主线，6 个可执行任务）

| 主线 | 编号 | 优先级 | 任务目标 | 涉及核心路径 |
|---|---|---|---|---|
| **发版与工程治理** | **R1** | **P0** | 三包版本号同步升级至 `0.14.0-alpha.0`，完善版本同步与 `pack:all` 校验 | `packages/{venue-engine,venue-seating,venue-three}/package.json`、`scripts/pack-all.mjs`、`reviews/budgets.json` |
| **底层模型演进** | **C1** | **P0** | 落地 `rfc-unified-document.md` **Phase A**：`VenueEntity.parametric` 可选元数据与 `toVenueDocument` 无损写入 | `packages/venue-model/src/`、`packages/venue-engine/src/index.ts`、`packages/venue-engine/src/scene.ts` |
| **底层能力补齐** | **C2** | **P1** | `mountObjectEditor`（`./objects`）新增通用只读 **Ghost/Preview 预览层** 与 **Markers 投影接口**（解除智能排座下线 `VenueRoomCanvas.vue` 的最后阻塞） | `packages/venue-renderer/src/objects.ts`、新建 `object-preview.ts`、`packages/venue-model/src/markers.ts` |
| **重构 + 性能优化** | **R2** | **P1** | `routing.ts` 去重与缓存升级：`findRoute` 内部复用 `extractRoutingLayout` 并支持预提取 `layouts` 缓存 | `packages/venue-engine/src/routing.ts`、`tests/vitest/routing.test.ts` |
| **重构 + 易用性** | **R3** | **P1** | `viewer.ts`（1,038 行）模块瘦身拆解 + 新增 `focusSeats` / `focusSelection` 选区聚焦 Helper | `packages/venue-renderer/src/viewer.ts`、`viewer-labels.ts`、`profiles.ts` |
| **收口与文档同步** | **R4** | **P2** | 刷新 `budgets.json`、同步 `docs/reference/`、`docs/guide/` 与 `CHANGELOG.md`，确认全量门禁通过 | `CHANGELOG.md`、`docs/`、`reviews/budgets.json` |

> **源码核实排除项**：`feedback-smart-seating-platform-0.14.md` 中 2.3 提到的「`checkClearance` 未跳过 `occupiesSpace === false`」经核实为**误报**（`space.ts:285` 已通过 `contactMode` 自动跳过纯 `occupiesSpace: false` 体元，仅当同时设置 `reserveFootprint`/`protected` 时才检测投影保护区），本轮**不要改动** `checkClearance` 既有语义，仅在 JSDoc 中补一句说明即可。

---

## 2. 详细任务规格与验收标准

### R1（P0）：三包版本对齐与打包治理
- **痛点**：`0.13` 迭代合入 `main` 后，三个对外包的 `package.json` 仍停留在 `0.12.0-alpha.0`，导致 `npm run pack:all` 产出的 tarball 文件名与下游 `package-lock.json` 无法区分版本。
- **改动要求**：
  1. 将 `packages/venue-engine/package.json`、`packages/venue-seating/package.json`、`packages/venue-three/package.json` 的 `version` 统一升至 `0.14.0-alpha.0`（同步检查内部 peer/dependency 声明无冲突）。
  2. 新增轻量脚本（如 `scripts/bump-version.mjs` 或在 `scripts/pack-all.mjs` 中校验三包 `version` 一致，不一致则直接报错退出），避免后续版本漂移。
  3. 同步更新 `reviews/budgets.json` 中的 `version` 字段。
- **验收标准**：`npm run pack:all` 产出 `0.14.0-alpha.0` 三包 tarball 且三包版本一致性校验通过。

### C1（P0）：统一参数化文档 Phase A（`VenueEntity.parametric`）
- **背景**：`easy-events` 全仓仍有 14 处反复执行 `toVenueDocument(plan)`，而 `VenueDocument` 展开后丢失了参数化布局信息。按 `docs/rfc-unified-document.md` 启动 Phase A，为后续 `Plan` 与 `VenueDocument` 统一铺路，且保持 **100% 向后兼容**。
- **改动要求**：
  1. 在 `packages/venue-model` 中新增类型并从根入口 `@itagan/venue-engine` 及 `./scene` 导出：
     ```ts
     export type ParametricGenerator = "rows" | "table" | "fan" | "ellipse" | "stadium";
     export interface ParametricSpec {
       generator: ParametricGenerator;
       version: number;
       params: Record<string, ExtensionValue>; // 统一米制单位
     }
     ```
     在 `VenueEntity` 上新增可选字段 `parametric?: ParametricSpec`。
  2. 在 `validateVenueDocument` / `parseVenueDocument` 中校验 `entity.parametric`（`generator` 合法、`version` 为正安全整数、`params` 复用 `isValidExtensionFields` 有界校验，违规报 `VenueError("INVALID_DOCUMENT", ...)`）。
  3. 在 `toVenueDocument(plan)` 投影时，将参数化排块/桌台的布局参数按米制（乘以 `metersPerUnit`）无损写入 `entity.parametric`；`seats[]` 展开源保持不变，只读查看器（2D/3D）零开销忽略该字段。
  4. 补充 Vitest 单测：校验合法/非法 `parametric`、原型污染防护、`toVenueDocument(plan)` 写入一致性，以及大场馆（50k 席）体积与耗时无回归（`npm run test:budgets`）。

### C2（P1）：`mountObjectEditor`（`./objects`）新增只读预览叠加层与标记投影
- **痛点**：`smart-seating-platform` 下线旧 2D 编辑画布（`VenueRoomCanvas.vue`）的唯一剩余 SDK 阻塞，是 `mountObjectEditor` 缺少通用的只读预览层（用于拖拽变换候选、批量阵列/模板幽灵预览、新建分区虚框）和标记投影（用于空间冲突红点/提示气泡）。
- **设计要求（严格保持业务无关，且先拆模块不撑爆 `objects.ts`）**：
  1. 新建 `packages/venue-renderer/src/object-preview.ts` 负责绘制只读预览图形（支持矩形/圆/多边形轮廓、半透明填充与虚线描边，完全不可拾取 `eventMode = "none"`），在 `objects.ts` 中挂载到实体层之上、选中手柄层之下。
  2. 为 `mountObjectEditor` 返回句柄新增通用 API：
     - `setPreviewShapes(shapes: readonly ObjectPreviewShape[])`：绘制通用只读幽灵轮廓/候选框（传 `[]` 清空），不修改 `snapshot`、不触发命令历史。
     - `setMarkers(items: readonly VenueMarker[])` / `patchMarkers(changes)` / `projectMarkers(): ProjectedMarker[]`：复用 `@itagan/venue-model/markers` 的 `createMarkerStore` 与统一视口帧，返回屏幕坐标供宿主渲染冲突标记或标签（与 `createSceneViewer` 契约保持一致）。
  3. 同步确保 `destroy()` 彻底释放新增图层与 marker store，不留内存泄漏。
- **验收标准**：新增 Vitest 单测与浏览器 E2E 测试，覆盖幽灵预览增删改清空、多楼层切换过滤、标记投影坐标换算以及与 `renderHooks.drawEntity` / 手柄拖拽的兼容性。

### R2（P1）：`routing.ts` 内部重构去重与预提取布局缓存
- **痛点**：`packages/venue-engine/src/routing.ts`（740 行）中 `findRoute` 与 `extractRoutingLayout` 存在重复的实体/走廊收集循环，且 `findRoute` 无法复用宿主已提取的楼层布局缓存。
- **改动要求**：
  1. 重构 `findRoute`，内部统一复用 `extractRoutingLayout`（消除重复收集逻辑，保证两者对 `occupiesSpace`、`obstacle`、`corridor`、`connectors` 语义 100% 一致）。
  2. 在 `RouteOptions` 中新增可选参数 `layouts?: ReadonlyMap<string, FloorRoutingLayout> | Readonly<Record<string, FloorRoutingLayout>>`：
     - 当传入对应楼层的 `FloorRoutingLayout` 时，直接跳过该楼层的 `toSpatialVolumes` 遍历，同时注意处理起终点所在实体的排除语义（避免因缓存导致起终点自身被当成障碍锁死）。
  3. 补充 `tests/vitest/routing.test.ts` 单测：验证传 `layouts` 缓存与直接传 `doc` 产出完全一致的路径、起终点实体排除正常、以及跨楼层混合缓存场景。

### R3（P1）：`viewer.ts` 模块瘦身拆解 + `focusSeats` / `focusSelection`
- **痛点**：
  - `packages/venue-renderer/src/viewer.ts` 已达 **1,038 行**（全仓唯一破千行文件），职责过重（挂载生命周期、绘制管线、框选桥接、视口聚焦、事件订阅混在一起）。
  - `easy-events` 售控台迁到 `createSceneViewer` 后，每次聚焦选中座位都需宿主手写循环求 `minX/maxX/minZ/maxZ` 再调 `focusBounds`。
- **改动要求**：
  1. **模块化拆解 `viewer.ts`**（目标降至 **< 750 行**，纯内部重构零破坏公开导出）：
     - 将框选坐标转换、选框绘制与 `PointerMarqueePort` 装配抽至独立模块（如 `viewer-marquee.ts`）。
     - 将 `focusBounds` / `focusSeat` / `focusEntity` / `focusSeats` / `focusSelection` 相关的视口边界计算收敛至 `viewer-labels.ts` 或独立的 `viewer-focus.ts`。
  2. **新增 `focusSeats` 与 `focusSelection`**：
     - `focusSeats(seatIds: Iterable<string>, options?: FocusEntityOptions): boolean`：计算当前楼层有效可见座位的联合包围盒（单座时退化为 `focusSeat` 或带合理最小边距），聚焦并返回是否成功聚焦（空集合或无当前楼层有效座位时安全返回 `false`，不抛异常）。
     - `focusSelection(options?: FocusEntityOptions): boolean`：快捷委托给 `focusSeats(model.selection, options)`。
     - 确保 `createSceneViewer` 自动继承这两个方法。
  3. 补充 Vitest 单测覆盖空集合、单座、多座跨排、跨楼层过滤场景。

### R4（P2）：预算刷新、文档同步与质量门禁
1. 在 `packages/venue-engine/src/space.ts` 的 `checkClearance` JSDoc 中补充说明：`contactMode` 已自动跳过纯 `occupiesSpace: false` 体元（仅同时标记 `reserveFootprint`/`protected` 时检测投影净空）。
2. 检查各入口 gzip 体积（`npm run test:budgets`），仅在合理新增能力且审阅确认后刷新 `reviews/budgets.json`（严格控制 `./objects`、`./viewer`、`./routing`、根入口增量，防止无谓膨胀）。
3. 更新 `CHANGELOG.md`（新增 `0.14.0-alpha.0` 变更记录），运行 `npm run docs:sync && npm run docs:check` 同步全部参考文档与指南示例。

---

## 3. 明确不做（保持架构边界）

- 不在本轮实现 `rfc-unified-document.md` 的 Phase B/C（`rebuildEntityFromParametric` 与移除 `Plan` 留到 `0.15` / `1.0` 单独推进，控制单轮风险）。
- 不将具体行业低模资产、大屏动态 `CanvasTexture`、业务灯光主题、排座/售控业务规则写入核心包。
- 不修改 `checkClearance` 对 `contactMode` 的既有空间策略语义。

---

## 4. 全量验收门禁

完成后必须逐项跑通并贴出结果：
1. `npm run verify`（`typecheck`、`test:unit`、`test:vitest`、`test:pack`、`test:budgets`）
2. `npm run test:viewer-e2e`
3. `npm run docs:sync && npm run docs:check`
4. `npm run lint && npm run format:check`
5. `npm run pack:all`（验证输出三包均为 `0.14.0-alpha.0`，且工作区无临时 `.tgz` 残留）
