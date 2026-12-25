# SDK 迭代路线图与重构计划

当前版本为 `0.20.0-alpha.0`。本轮完成排座求解器物理迁入 `@itagan/venue-seating`（移除 `./seating`）、场景预设去业务化为通用规模档位（`ScaleProfile` + `defineSceneProfile`）、声明式实体注册表（`createEntityRegistry`）、`VenueError` 基类收口、编辑器模块拆分与热路径零序列化（含 3D 按需楼层构建与 `syncVenueDocumentFromPlan` 增量文档同步）。后续进入性能验证和公开 API 冻结。

> 以下为 0.9 阶段的历史评审和备选方案。当前架构与迁移方式见[架构指南](./architecture)和[迁移说明](./migration)。

- **核心设计原则**：`@itagan/venue-engine` 只提供通用底层能力（几何、空间策略、文档与命令会话、布局原语、渲染与交互状态机），**不包含任何业务规则、售卖逻辑或硬编码业务名称**；领域预设与排座便利层由 `@itagan/venue-seating` 或宿主应用承载。

## 一、多场景支撑度评估

| 场景 | 当前已具备的底层能力 | 后续演进缺口 |
|---|---|---|
| **娱乐演出（座位设计器 + 选座购票）** | 10 万席分块渲染与 WebGL 分片上传、`contiguousRun` 连座滑窗、`patchSeatStates` 增量态/透明度、`SeatOverlay`、扇形/弧形/椭圆看台、2D/3D `pickable` 拾取 | `VenueEntity → SpatialVolume` 统一导出桥接、通用图层/锁/显隐、结构化错误码与多语言映射 |
| **会务会场（搭建编辑 + 排座分座）** | `createSceneSession` 不可变命令与乐观锁、`createAssemblyIndex` 吸附/对齐/避让/堆叠、`solveAllocation` / `solveWithDiagnostics`、`@itagan/venue-seating` 预设工厂 | `Plan`/`Block`（绘图单位）与 `VenueDocument`/`VenueEntity`（米制）双模型割裂、`objects.ts` 受控编辑器未适配 `"object"` 与 `pickable`、通道净宽只读校验对外导出 |
| **其他空间场景（宴会 / 影院 / 体育馆 / 考场 / 展位 / 工位）** | `extension` + `outline`（最多 512 顶点凹多边形）、`SpatialPolicy`（`occupiesSpace` / `reserveFootprint` / `protected` / `stackable` / `pickable` / `blocksSight`）、3D 拉伸与变换手柄 | 统一底图参考层（`underlay` 比例尺校准）、解耦 `viewer.ts` 中硬编码的 `standing` 非座位区域点选、核心包与排座算法包的物理边界切清 |

## 二、架构深度审查发现（5 处核心短板）

1. **双数据模型割裂（`Plan`/`Block` vs `VenueDocument`/`VenueEntity`）**：
   - 参数化制图与设计器层（`venue-placement`、`venue-core`、`venue-interaction`、`venue-renderer/sdk.ts`）使用绘图单位的 `Plan` / `Block`，且 `Block` 上没有 `SpatialPolicy`。
   - 权威场景与运行时层（`venue-model/scene.ts`、`./scene`、`./viewer`、`./objects`、`@itagan/venue-three`、`assembly.ts`）使用米制的 `VenueDocument` / `VenueEntity`。
   - 目前 `@itagan/venue-seating/src/presets.ts` 返回 `{ block: Partial<Block>, spatial: SpatialPolicy }`，横跨了两套模型，宿主接入 `./scene` 或 `@itagan/venue-three` 时仍需手动二次转换。
2. **受控编辑器 `objects.ts` 与查看器 `viewer.ts` 仍有 `kind` 硬编码**：
   - `packages/venue-renderer/src/objects.ts`（第 141、270、276、292 行）仍按 `kind === "table" | "rows" | "stage" | "boundary"` 分支，未将通用 `"object"` 纳入对齐/碰撞与交互，也未过滤 `pickable === false`。
   - `packages/venue-renderer/src/viewer.ts` 仍将 `b.kind === "standing"` 硬编码为唯一“非座位可点选区域（返回 `placeId`）”。
3. **已有底层几何函数尚未下沉与桥接**：
   - `packages/venue-engine/src/assembly.ts` 内部已实现 `solids(e)` 与 `separation(a, b)`（支持圆-圆、圆-多边形、多边形-多边形欧氏净距），但未下沉至 `solid.ts` / `./space`，也未对外导出 `toSpatialVolumes(entities)` 与 `checkEntitySightlines(entities, sightlines)`，导致宿主调用 `checkSightlines` 时不得不自己重算旋转与高度。
4. **`VenueDocument` 版本演进与错误体系未工程化**：
   - `packages/venue-model/src/scene.ts` 已定义 `schemaVersion: 1`，但写死字面量 `1` 且缺少版本迁移管线，后续引入 `layers` / `underlay` 等字段时缺少统一升版机制。
   - 各包校验与编辑报错仍直接抛出中文 `RangeError` 文案，缺少结构化 `code`（不利于国际化、前端映射与监控聚合）。
5. **主包与排座领域包的物理边界尚未彻底切开**：
   - `packages/venue-engine/src/` 中仍直接保留 `seating.ts`、`pair-matching.ts`、`rules.ts`、`runs.ts`、`components.ts`、`worker.ts`；`@itagan/venue-seating` 仅做预设与薄重导出。

## 三、最新分阶段迭代计划（P1 → P4）

### P1 · 空间几何下沉、体素桥接与 `objects.ts` 能力补齐（已完成）

- **目标**：复用已有内部算法形成完整空间检查闭环，补齐 2D 受控编辑器对通用对象与 `pickable` 的支持。
- **具体任务**：
  1. 将 `assembly.ts` 中的 `separation(a, b)` 下沉至 `packages/venue-engine/src/solid.ts`，在 `./space` 导出 `separation` 与 `checkClearance(a, b, minGap)`（通道净宽/消防间距/圆桌间距只读检查）。
  2. 基于 `assembly.ts` 已有 `solids(e)` 与 `entityPolicy(e)`，在 `./scene` 导出 `toSpatialVolumes(entities, options?)` 与 `checkEntitySightlines(entities, sightlines)`，保证 2D/3D/视线检查共用同一套旋转与高程基准。
  3. 修复 `packages/venue-renderer/src/objects.ts`：纳入 `kind === "object"` 参与对齐与交互，并尊重 `spatial.pickable === false`。
  4. 为 `@itagan/venue-seating` 补充面向 `VenueDocument` 的米制实体预设构造器（或 `toVenueEntity` 转换辅助），消除 `{ block, spatial }` 的双模型割裂。
  5. 在 `tests/three.mjs` 与 2D 查看器/对象编辑器测试中补齐 `spatial.pickable: false`、`appearance.symbol` 回退与 `checkClearance` / `checkEntitySightlines` 回归测试。
- **验收标准**：`npm run verify` 全绿；`vite.config.ts` 的 `./space` 独立边界校验通过（仅依赖 `venue-geometry` 与 `solid.ts`/`space.ts`）。

### P2 · 通用文档模型演进（已完成）

- **目标**：让展位、工位、宴会、考场等非传统看台场景无需借用 `standing` / `stage` 语义即可完整接入。
- **具体任务**：
  1. 将 `viewer.ts` 中非座位可点选区域的判定从硬编码 `b.kind === "standing"` 解耦为通用策略（例如 `pickableArea` / `isSelectableArea` 配置，默认兼容 `standing`）。
  2. 为 `VenueDocument` 建立可扩展的 `schemaVersion` 迁移入口（保留对 v1 文档的读取兼容），新增可选的 `layers`（显隐/锁定/排序）与 `underlay`（底图 URL、米制宽深、偏移、旋转、透明度），仅定义数据结构与渲染钩子，不绑定上传/存储。
  3. 将 `packages/venue-renderer/src/render.ts` 绘制分支进一步收口至 `appearance.symbol` 与通用轮廓/样式规则。
- **验收标准**：无需改动核心包代码，即可通过 `extension` + `layers` + `underlay` 搭建展位图或共享工位图。

### P3 · 错误码标准化与国际化就绪（已完成）

- **目标**：让宿主按稳定错误码处理异常与多语言文案，不再依赖自然语言字符串匹配。
- **具体任务**：
  1. 在 `@itagan/venue-model` 定义轻量 `VenueError`（继承 `Error`，提供 `code`、`message`、`context`），逐步替换 `venue-model`、`venue-engine`、`venue-three` 中散落的中文 `RangeError` 文案。
  2. 同步更新 `docs/guide/troubleshooting.md`、`docs/guide/api.md` 与自动 API 参考。
- **验收标准**：所有公共校验、会话提交、求解器与 3D 编辑异常均携带稳定 `code`。

### P4 · 多场景最小模板与包边界演进（模板已完成，求解器物理迁出留待 1.0）

- **目标**：让 `@itagan/venue-engine` 保持纯粹的通用空间引擎定位，并用真实多场景模板持续检验抽象边界。
- **具体任务**：
  1. 将排座求解器实现（`pair-matching.ts`、`rules.ts`、`runs.ts`、`components.ts`、`worker.ts`）物理迁移至 `@itagan/venue-seating`；按大版本决定 `@itagan/venue-engine/seating` 保留薄代理还是正式移除。
  2. 新增两个不进核心包的最小集成示例：`examples/performance-ticketing/`（演出选座购票最小闭环）与 `examples/exhibition-booths/`（展位图自定义多边形最小闭环）。
- **验收标准**：主包不含排座算法实现；所有示例仅通过公开 ESM 入口消费，不引用任何内部路径。

## 四、现有接入不兼容改动说明

### 1. 已在 `0.9.0-local.0`（已合入 `main`）落地的不兼容改动

本次重构不保留旧中文枚举向后兼容，现有接入方升级时需逐项核对：

| 模块 / 字段 | 旧写法（已移除） | 新写法（当前 `main`） | 影响范围 |
|---|---|---|---|
| `Block.layout` | `"直排"` / `"弧形"` / `"扇形"` / `"椭圆"` | `"linear"` / `"arc"` / `"fan"` / `"ellipse"` | 布局创建、保存数据、判断分支 |
| `tableShape` | `"圆形"` / `"矩形"` | `"circle"` / `"rect"` | 桌位数据、几何与渲染 |
| `StadiumOptions.shape` | `"圆形"` / `"椭圆形"` / `"跑道式"` | `"circle"` / `"ellipse"` / `"racetrack"` | 看台生成参数 |
| 渲染器 `objectType` | `"舞台"` / `"入口"`・`"舞池"` / `"墙"` | `"platform"` / `"zone"` / `"panel"` | 2D 对象样式渲染（已支持自动回退到 `appearance.symbol`） |
| 底层默认业务名称 | 自动回退 `"舞台"` / `"看台"` / `"站区"` / `"入口"` | 不再内置中文默认名（回退为空或 `entity.id`） | 需由宿主或 `@itagan/venue-seating` 显式传入 `name` |
| `session.ts` `objects` 校验 | 限制 `item.kind` 必须为 `"stage"` 或 `"object"` | 仅按能力校验（必须有 `extension` 与合法 `outline`） | 所有合法 `extension + outline` 实体均可通过结构编辑 |
| `spatial.pickable` | 此前仅定义与校验，2D/3D 拾取未实际生效 | `pickable: false` 现已在 2D `hitTest` 与 3D `identify` / `pick` 实际生效并跳过命中 | 此前误配 `pickable: false` 的对象将不再响应点击/射线拾取 |

详细迁移步骤见 [破坏性变更及迁移说明](./migration)。

### 2. P1–P4 规划中的潜在不兼容改动

| 阶段 | 潜在不兼容点 | 兼容 / 迁移建议 |
|---|---|---|
| **P1** | `objects.ts` 接入 `pickable: false` 后，不可拾取对象将不再响应拖拽；`@itagan/venue-seating` 预设若新增米制实体模式 | 保留现有函数签名，新增独立米制构造器或显式选项，不破坏既有调用 |
| **P2** | `VenueDocument` 扩展 `layers` / `underlay` 与 `viewer.ts` 可选区域策略 | v1 文档通过默认迁移规则保持可读；`viewer.ts` 默认仍将 `standing` 视为可选区域，仅在宿主显式传策略时覆盖 |
| **P3** | 异常由 `RangeError` 改为 `VenueError`（继承 `Error`） | 若宿主存在 `err instanceof RangeError` 或中文正则断言，需迁移为按 `err.code` 判断 |
| **P4** | 若将 `@itagan/venue-engine/seating` 迁出主包 | 按大版本发布，过渡期可保留薄重导出层，接入方统一切换至 `@itagan/venue-seating` |

## 交叉引用

- [模块划分与依赖关系](./modules)
- [空间策略与视线检查](./space)
- [破坏性变更及迁移说明](./migration)
- [完整公共 API 参考手册](./api)
