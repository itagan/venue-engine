# SDK 迭代路线图与重构计划

本文档记录 `@itagan/venue-engine`、`@itagan/venue-seating` 与 `@itagan/venue-three` 面向**娱乐演出、会务排座及其他通用空间场景**的演进计划，并集中说明现有接入方需要注意的不兼容改动。

- **当前基线**：`main` 分支（`f9137f8`，`0.9.0-local.0`）
- **核心设计原则**：`@itagan/venue-engine` 只提供通用底层能力（几何、空间策略、文档与命令会话、布局原语、渲染与交互状态机），**不包含任何业务规则、售卖逻辑或硬编码业务名称**；领域预设与排座业务便利层由 `@itagan/venue-seating` 或宿主应用承载。

## 一、多场景支撑度评估

| 场景 | 当前已具备的底层能力 | 后续演进缺口 |
|---|---|---|
| **娱乐演出（座位设计器 + 选座购票）** | 10 万席分块渲染与 WebGL 分片上传、`contiguousRun` 连座滑窗、`patchSeatStates` 增量态/透明度、`SeatOverlay`、扇形/弧形/椭圆看台、2D/3D `pickable` 拾取 | `VenueEntity → SpatialVolume` 标准桥接、通用图层/锁/显隐、结构化错误码与多语言映射 |
| **会务会场（搭建编辑 + 排座分座）** | `createSceneSession` 不可变命令与乐观锁、`createAssemblyIndex` 吸附/对齐/避让/堆叠、`solveAllocation` / `solveWithDiagnostics`、`@itagan/venue-seating` 预设工厂 | 自定义设施（茶歇台、LED、导视、柱体）低摩擦创建、通道净宽与消防间距只读校验 |
| **其他空间场景（宴会 / 影院 / 体育馆 / 考场 / 展位 / 工位）** | `extension` + `outline`（最多 512 顶点凹多边形）、`SpatialPolicy`（`occupiesSpace` / `reserveFootprint` / `protected` / `stackable` / `pickable` / `blocksSight`）、3D 拉伸与变换手柄 | 统一底图参考层（图片/SVG/CAD 比例尺校准）、解耦 `standing` 的非座位区域点选能力、核心包与排座算法包的进一步清晰化 |

## 二、现存核心架构短板

1. **能力模型未完全替代 `kind` 分支**：`packages/venue-model/src/scene.ts` 中 `VenueEntity.kind` 仍并列 `"object" | "rows" | "table" | "standing" | "stage" | "text" | "boundary"`；`venue-renderer` 和 `venue-three` 仍有部分按 `kind` 决定渲染与拾取语义的分支。
2. **缺少文档到空间体素的统一桥接**：`./space` 已提供 `checkSightlines(volumes, sightlines)`，但宿主仍需手动将 `VenueEntity` 的 `position`、`rotation`、`outline`、`height` 转换为 `SpatialVolume[]`。
3. **主包与排座领域包的边界尚未彻底切开**：`packages/venue-engine/src/` 中仍直接保留 `seating.ts`、`pair-matching.ts`、`rules.ts`、`runs.ts`、`components.ts`、`worker.ts`；`@itagan/venue-seating` 目前主要是预设工厂与再导出。
4. **错误体系缺少结构化错误码**：各包校验与编辑报错仍以中文 `RangeError` 文案为主，缺少统一的 `code` 供国际化、日志聚合和前端提示映射。
5. **通用图层与底图能力缺位**：尚无统一的图层树（`layers` / `visible` / `locked` / `zIndex`）、底图参考层（`underlay`）及通道最小净宽只读检查。

## 三、分阶段迭代计划（P1 → P4）

### P1 · 空间能力闭环与桥接（低风险，向后兼容）

- **目标**：消除宿主侧重复的空间体素转换与间距计算逻辑，巩固 2D/3D 拾取一致性。
- **范围**：
  - 在 `./scene` / `assembly.ts` 新增 `toSpatialVolumes(entities, options?)` 与 `checkEntitySightlines(entities, sightlines)`，统一旋转方向与 `baseY` / `topY` 计算。
  - 在 `./space` 新增最小净距/通道宽度只读检查 `checkClearance(a, b, minGap)`。
  - 在 `tests/three.mjs` 与 2D 查看器测试中补齐 `spatial.pickable: false` 及 `appearance.symbol` 回退断言。
- **验收标准**：`npm run verify` 全绿；2D/3D 与 `./space` 使用同一套体素语义，无 Pixi/Three 反向依赖。

### P2 · 通用文档模型收敛（核心解耦）

- **目标**：让非座位/非会务场景无需借用 `standing` 或 `stage` 等历史语义即可完整接入。
- **范围**：
  - 将 `viewer.ts` 中“非座位可点选区域”从硬编码 `b.kind === "standing"` 解耦为通用能力/回调（例如 `pickMode` 或 `isSelectableArea`）。
  - 在 `VenueDocument` 中新增可选的 `schemaVersion`、`layers`（显隐/锁定/排序）与 `underlay`（底图 URL、米制尺寸、偏移、旋转、透明度），仅定义契约与渲染钩子，不绑定上传或存储业务。
  - 进一步将 `packages/venue-renderer/src/render.ts` 绘制分支收口到 `appearance.symbol` 与通用轮廓/样式规则。
- **验收标准**：在不改动核心包代码的前提下，可通过 `extension` + `layers` + `underlay` 搭建展位图或共享工位图。

### P3 · 错误码标准化与国际化就绪

- **目标**：让宿主可稳定捕获错误类型并自行展示多语言文案。
- **范围**：
  - 引入轻量 `VenueError`（`code`、`message`、`context`），逐步替代 `venue-model`、`venue-engine`、`venue-three` 中散落的硬编码中文 `RangeError` 文案。
  - 同步更新 `docs/guide/troubleshooting.md`、`docs/guide/api.md` 与参考生成脚本。
- **验收标准**：所有公共校验与会话异常均携带稳定 `code`，错误断言不依赖自然语言文案。

### P4 · 包边界彻底清晰化与多场景模板验证（可选破坏性演进）

- **目标**：确保 `@itagan/venue-engine` 保持纯粹的通用空间引擎定位。
- **范围**：
  - 评估将排座求解器实现（`pair-matching.ts`、`rules.ts`、`runs.ts`、`components.ts`、`worker.ts`）物理迁移至 `@itagan/venue-seating`（`@itagan/venue-engine/seating` 视情况保留薄代理或按大版本废弃）。
  - 新增两个独立最小示例（不打入核心包）：`examples/performance-ticketing/`（演出选座购票）与 `examples/exhibition-booths/`（展位图自定义多边形）。
- **验收标准**：主包不含排座算法实现，示例均仅通过公开 ESM 入口消费。

## 四、现有接入不兼容改动说明

### 1. 已在 `0.9.0-local.0`（`main`）落地的不兼容改动

本次重构不保留旧中文枚举向后兼容，现有接入方升级时需逐项核对：

| 模块 / 字段 | 旧写法（已移除） | 新写法（当前 `main`） | 影响范围 |
|---|---|---|---|
| `Block.layout` | `"直排"` / `"弧形"` / `"扇形"` / `"椭圆"` | `"linear"` / `"arc"` / `"fan"` / `"ellipse"` | 布局创建、保存数据、判断分支 |
| `tableShape` | `"圆形"` / `"矩形"` | `"circle"` / `"rect"` | 桌位数据、几何与渲染 |
| `StadiumOptions.shape` | `"圆形"` / `"椭圆形"` / `"跑道式"` | `"circle"` / `"ellipse"` / `"racetrack"` | 看台生成参数 |
| 渲染器 `objectType` | `"舞台"` / `"入口"`・`"舞池"` / `"墙"` | `"platform"` / `"zone"` / `"panel"` | 2D 对象样式渲染（现已支持自动回退到 `appearance.symbol`） |
| 底层默认业务名称 | 自动回退 `"舞台"` / `"看台"` / `"站区"` / `"入口"` | 不再内置中文默认名（回退为空或 `entity.id`） | 需由宿主或 `@itagan/venue-seating` 显式传入 `name` |
| `session.ts` `objects` 校验 | 限制 `item.kind` 必须为 `"stage"` 或 `"object"` | 仅按能力校验（必须有 `extension` 与合法 `outline`） | 所有合法 `extension + outline` 实体均可通过结构编辑 |
| `spatial.pickable` | 此前仅定义与校验，2D/3D 拾取未实际生效 | `pickable: false` 现已在 2D `hitTest` 与 3D `identify` / `pick` 实际生效并跳过命中 | 此前误配 `pickable: false` 的对象将不再响应点击/射线拾取 |

详细升级步骤见 [破坏性变更及迁移说明](./migration)。

### 2. P1–P4 规划中的潜在不兼容改动

| 阶段 | 潜在不兼容点 | 兼容 / 迁移建议 |
|---|---|---|
| **P1** | 无破坏性变更 | 均为新增 API（`toSpatialVolumes`、`checkEntitySightlines`、`checkClearance`）与行为测试补齐 |
| **P2** | 若调整 `viewer.ts` 默认非座位可点选规则 | 默认保留 `standing` 为可点选；仅在宿主显式传入 `pickMode` / `isSelectableArea` 时覆盖 |
| **P3** | 错误对象文案或类型改为 `VenueError` | `VenueError` 建议继承 `Error` 并保留 `.message`；宿主从正则匹配中文报错迁移到按 `.code` 判断 |
| **P4** | 若将 `@itagan/venue-engine/seating` 迁出主包 | 按大版本发布，迁移期内可保留薄重导出层，接入方逐步改用 `@itagan/venue-seating` |

## 交叉引用

- [模块划分与依赖关系](./modules)
- [空间策略与视线检查](./space)
- [破坏性变更及迁移说明](./migration)
- [完整公共 API 参考手册](./api)
