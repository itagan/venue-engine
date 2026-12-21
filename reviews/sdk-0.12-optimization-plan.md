# venue-engine 0.12 技术优化与通用性迭代计划

- **基线提交**：`6665003`（`0.11.0-alpha.2`）
- **适用对象**：自动化编码代理（AI Coding Agent）与核心维护者
- **目标**：在不破坏现有 12 个 ESM 子入口契约、体积预算与零框架耦合的前提下，收口代码与契约债务、补齐测试覆盖率、提升多空间/多场馆场景的通用性与扩展能力，为 `0.12.x` 及 `1.0.0` 做准备。

---

## 0. 执行红线与协作规范（AI 执行必读）

任何迭代任务在编码与提交前必须严格遵守以下规则（与仓库 `CONTRIBUTING.md` 一致）：

1. **分支隔离**：每个独立任务单开一条分支（`fix/*`、`perf/*`、`feat/*`、`refactor/*`、`test/*`），合并前必须通过全部门禁；不同主题禁止堆叠在同一分支。
2. **禁止破坏包边界**：`packages/venue-engine/vite.config.ts` 内置 `check-entry-boundaries` 检查。
   - 纯入口（`.`、`./space`、`./scene`、`./seating`、`./core`、`./geometry`、`./layout`、`./interaction`）禁止引入 `pixi.js` 或 `venue-renderer`。
   - 全仓禁止引入业务代码或 UI 框架（`vue`、`react`、`element-plus`、`vant`）。
   - `./space` 仅允许依赖 `venue-geometry/src/` 与 `venue-engine/src/(space|solid).ts`。
3. **代码质量硬指标**：
   - 禁止新增 `any`、`@ts-ignore`、`@ts-expect-error`、`console.*`、`TODO/FIXME`。
   - 所有公开 API 的参数与状态错误统一抛出 `VenueError`（带语义化 `VenueErrorCode`）。
   - 保持向后兼容；若涉及 Schema 或公开类型扩展，必须通过可选字段或 `schemaVersion` 兼容旧文档。
4. **体积与性能预算**：不得突破 `reviews/budgets.json` 中定义的各入口体积与性能基线；新增功能如影响体积需评估是否放在独立子入口。
5. **标准验收命令**（每个任务合并前必跑）：
   ```bash
   npm run lint
   npm run format:check
   npm run verify
   npm run test:vitest
   npm run test:viewer-e2e   # 涉及 venue-renderer / venue-interaction 时必跑
   ```

---

## 阶段 1：高收益债务收口与性能/测试补强（优先执行）

> 目标：清理静态审查中发现的契约不一致、局部性能瓶颈与测试覆盖盲区。所有任务风险低、边界清晰、可独立合入 `main`。

### Task 1.1：统一异常与日志规范，补齐 `drawing.ts` 的 `x-*` 自定义实体闭环
- **建议分支**：`fix/contract-consistency`
- **涉及文件**：
  - `packages/venue-engine/src/drawing.ts`（第 84 行）
  - `packages/venue-model/src/document.ts`（第 191、203、216 行）
  - `packages/venue-renderer/src/index.ts`（第 492 行）
  - `packages/venue-engine/src/assembly.ts`（第 117 行）
- **现状问题**：
  1. `venue-model/src/kinds.ts` 已引入 `x-*` 自定义类型以替代借用 `"stage"`，但 `polygonDraft().finish()`（`drawing.ts:84`）仍硬编码 `kind: "stage"`。
  2. `document.ts` 的 `checkStructure` 有 3 处抛出原生 `TypeError`，未统一为 `VenueError`。
  3. `venue-renderer/src/index.ts:492` 存在裸 `console.error(e)`，未走错误回调或统一异常处理。
  4. `assembly.ts:117` 将 `features` 障碍物临时构造为 `kind: "stage"`（内部适配虽不外泄，但语义应改为 `"object"` 以彻底解耦 `"stage"`）。
- **实施要求**：
  1. 在 `ObjectTool`（`drawing.ts`）中允许可选指定 `kind?: CustomEntityKind | "object" | "stage"`；若未指定且 `tool.type` 符合 `x-*` 或可安全归一化，优先保持向后兼容（例如：若调用方传入 `kind` 则使用该 `kind` 并用 `isObjectLikeKind` 校验，未传时默认 `"object"` 或保留兼容策略——**先检查现有 `tests/` 是否断言 `kind === "stage"`，若已有回归测试断言 `"stage"`，则通过可选参数 `kind` 暴露 `x-*` 能力并补充文档，不破坏旧测试**）。
  2. 将 `document.ts:191/203/216` 的 `TypeError` 替换为 `VenueError("INVALID_DOCUMENT", ...)`（同步确认现有测试中是否捕获 `TypeError`，如测试只检查 `throws` 或消息则直接切换；若明确断言 `TypeError`，在 commit 说明中标注并更新对应测试）。
  3. 移除 `venue-renderer/src/index.ts:492` 的 `console.error(e)`，改为透传给实例错误回调（若未提供则静默或按同模块既有模式处理）。
  4. 将 `assembly.ts:117` 内部包装障碍物的 `kind` 从 `"stage"` 改为 `"object"`。
- **验收标准**：
  - 全仓 `packages/*/src` 搜索 `console.` 结果为 0；搜索 `throw new (Error|TypeError|RangeError)` 结果为 0。
  - 新增 Vitest 单测覆盖 `polygonDraft` 指定 `x-*` 自定义 `kind`、`checkStructure` 抛出 `VenueError`、以及 `assembly` 障碍物碰撞回归。
  - `npm run verify` 全通过。

---

### Task 1.2：使用空间索引优化 `checkClearance` 从 $O(N^2)$ 至近 $O(N)$
- **建议分支**：`perf/space-clearance-index`
- **涉及文件**：
  - `packages/venue-engine/src/space.ts`（第 242–280 行）
  - `tests/vitest/space.test.ts`
- **现状问题**：
  - `checkClearance(volumes, minGap)` 当前对所有 `volumes` 做双重循环逐对计算 `separation`，千级实体（展位/工位/桌位）场景下计算量达百万次。
- **实施要求**：
  1. 按 `floorId` 分组；当单组数量 `<= 32` 时保留直接循环（零索引开销），超过阈值时使用 `@itagan/venue-geometry` 的 `createSpatialIndex` 建立包围盒索引。
  2. 查询每个体积时将自身 AABB 向外扩展 `minGap + 1e-6`，仅对候选集执行 `contactMode`、Y 轴区间与精确 `separation` 检测，并用索引序去重（仅检查 `j > i`）以保持与原实现**完全一致的输出顺序和去重语义**。
  3. 确保 `./space` 仍满足 `vite.config.ts` 的 `SPACE_ALLOWED_RE` 边界规则（`venue-geometry` 已被白名单允许）。
- **验收标准**：
  - `tests/vitest/space.test.ts` 新增对等性测试（随机生成 200+ 个多楼层体积，验证新实现与朴素 $O(N^2)$ 结果集合完全一致）及规模基准测试（2,000 个体积 `minGap = 0.8` 耗时应在几十毫秒级）。
  - `npm run verify` 与 `npm run test:budgets` 全通过（确认 `./space` 体积未超预算）。

---

### Task 1.3：补齐核心模块 Vitest 测试覆盖率并收紧阈值
- **建议分支**：`test/coverage-expansion`
- **涉及文件**：
  - `vitest.config.ts`
  - `tests/vitest/`（新增单测文件）
- **现状问题**：
  - `coverage/index.html` 显示 Vitest 总语句覆盖率仅 **10.95%**，且 `venue-seating`（0%）、`venue-three`（0%）、`venue-core`（8.48%）、`venue-placement`（14.71%）、`venue-geometry`（16.44%）覆盖严重不足，大量回归逻辑分散在独立 `.mjs` 脚本中未被覆盖率统计。
- **实施要求**（按优先级推进，不强求 Mock 完整 WebGL 驱动，优先覆盖所有纯逻辑与无头模块）：
  1. 新增 `tests/vitest/seating-presets.test.ts`：覆盖 `packages/venue-seating/src/presets.ts` 全部分支（圆桌/方桌/排块/站立区/舞台、参数边界与异常），将 `venue-seating` 覆盖率提至 **≥ 85%**。
  2. 新增 `tests/vitest/placement.test.ts`：覆盖 `venue-placement/src/base.ts`、`numbering.ts`、`rows.ts`、`stands.ts`、`stadium.ts`、`join.ts` 的核心几何生成与边界条件，将 `venue-placement` 行覆盖率提至 **≥ 65%**。
  3. 新增 `tests/vitest/geometry-spatial.test.ts`：覆盖 `spatial-index.ts`（含 `<=32` 退化路径、大物体退化桶、负坐标与极大跨度）、`hit.ts`、`path.ts`、`ellipse.ts`，将 `venue-geometry` 行覆盖率提至 **≥ 75%**。
  4. 新增 `tests/vitest/model-document.test.ts`：覆盖 `venue-model/src/document.ts`、`spatial.ts`、`markers.ts`、`viewer.ts` 的校验、投影、迁移与重叠检测，将 `venue-model` 行覆盖率提至 **≥ 70%**。
  5. 新增 `tests/vitest/assembly.test.ts` 与 `tests/vitest/seating-solver.test.ts`：覆盖 `assembly.ts` 连续碰撞/避让/房间约束，以及 `seating.ts`/`rules.ts`/`backends.ts` 的求解与诊断分支。
  6. 在 `vitest.config.ts` 中为上述已达标模块补齐 `coverage.thresholds` 门禁。
- **Non-Goals**：不要删除或破坏现有 `tests/*.mjs` 回归脚本，保持 `npm run test:unit` 照常通过。
- **验收标准**：
  - `npm run test:coverage` 稳定通过，全仓 Vitest 语句覆盖率提升至 **≥ 45%**，核心纯逻辑包（`venue-geometry`、`venue-model`、`venue-placement`、`venue-seating`、`venue-engine`）达标并锁定阈值。

---

## 阶段 2：补齐多空间场景通用性与扩展性短板（核心能力升级）

> 目标：使 `venue-engine` 从“演出 + 会议排座引擎”真正演进为“通用场馆与室内空间底座”，补齐会展、办公工位、室内地图与多楼层导航的关键原语。

### Task 2.1：扩展 `VenueEntity.extension.fields` 结构化表达能力
- **建议分支**：`feat/extension-structured-fields`
- **涉及文件**：
  - `packages/venue-model/src/scene.ts`
  - `packages/venue-model/src/viewer.ts`
  - `packages/venue-engine/src/drawing.ts`
  - `packages/venue-engine/src/scene.ts`
- **现状问题**：
  - `extension.fields` 当前只允许一层扁平的 `string | number | boolean`，会展展位（水电接口列表、承重参数、多语言名称）、办公工位（设备清单、预约标签）等场景无法直接存储结构化元数据。
- **设计要求**：
  1. 定义递归受限类型 `ExtensionValue`：
     ```ts
     export type ExtensionPrimitive = string | number | boolean;
     export type ExtensionValue =
       | ExtensionPrimitive
       | readonly ExtensionValue[]
       | { readonly [key: string]: ExtensionValue };
     ```
  2. 在 `venue-model/src/viewer.ts` 与 `drawing.ts` 中实现递归安全校验函数 `isValidExtensionValue(val, depth)`：
     - 限制最大嵌套深度（如 `MAX_EXTENSION_DEPTH = 4`）和单对象键数上限（防恶意深层负载）；
     - 拒绝 `NaN`/`Infinity`、`undefined`、函数、非普通对象原型（`Object.getPrototypeOf(v) !== Object.prototype`）及危险键（`__proto__`、`constructor`、`prototype`）。
  3. 保持对现有扁平 `fields` 100% 向后兼容，不改变 `schemaVersion`（属于 v2 兼容扩展）。
- **验收标准**：
  - 新增单测覆盖合法嵌套对象/数组、超深拒绝、非法原型/原型污染键拒绝、`NaN/Infinity` 拒绝、以及 `sceneSnapshot` 深度冻结后不可变性验证。
  - `npm run verify` 全通过。

---

### Task 2.2：新增无渲染多楼层空间寻路原语（`./routing` 或 `./space` 扩展）
- **建议分支**：`feat/spatial-routing`
- **涉及文件**：
  - `packages/venue-engine/src/routing.ts`（新建）
  - `packages/venue-engine/src/space.ts` 或新增子入口 `packages/venue-engine/package.json`（`./routing`）与 `vite.config.ts` 边界规则
  - `packages/venue-model/src/scene.ts`（若需补充跨层连接器类型）
- **现状问题**：
  - `venue-renderer` 仅提供被动绘制折线的 `RouteOverlay`，SDK 缺少从 `VenueDocument` 自动计算避障路径与跨楼层寻路（电梯/楼梯换乘）的能力。
- **设计要求**：
  1. **完全无渲染、零业务耦合**：输入为 `VenueDocument`（或其 `features` / `entities` / `floors`）+ 起点/终点（世界坐标或 `seatId` / `entityId`）+ 可选跨层连接器描述 `FloorConnector[]`（`id`, `fromFloorId`, `toFloorId`, `from: {x,z}`, `to: {x,z}`, `cost`, `accessible?: boolean`）。
  2. **单层网格 A* 避障寻路**：
     - 根据 `SpatialPolicy.occupiesSpace` 与 `features`（`obstacle` 为障碍，`corridor` 可降低通行权重）构建可配置分辨率（如默认 `0.5m`）的二维通行网格，支持可配置行人半径膨胀（`agentRadius`，默认 `0.3m`）及路径平滑（视线拉直 / Douglas-Peucker 简化）。
  3. **多楼层图路由**：
     - 当起终点不在同一楼层时，通过 `FloorConnector` 组合跨层路径，支持 `accessibleOnly: true`（仅走无障碍电梯/坡道）。
  4. **输出直接兼容 `RouteOverlay[]`**：返回按楼层分段的世界米制点列与总距离估算，可直接传入 `viewer.setRouteOverlays(...)`。
- **验收标准**：
  - 单测覆盖：单层绕障寻路、无解返回明确结果、走廊优先权重、多楼层换乘（普通 vs 无障碍模式）、输出格式可直接对接 `RouteOverlay`。
  - 严格通过 `check-entry-boundaries`（不依赖 Pixi/Three）及 `budgets.json`。

---

### Task 2.3：优化空间索引以支持无碰撞键与轻量增量场景
- **建议分支**：`refactor/spatial-index-hash`
- **涉及文件**：
  - `packages/venue-geometry/src/spatial-index.ts`
  - `tests/vitest/geometry-spatial.test.ts`
- **现状问题**：
  - `key = (cx, cy) => cx * 100003 + cy` 在负数坐标或大跨度坐标下可能产生桶碰撞。
- **实施要求**：
  1. 将二维整数格坐标打包改为无碰撞映射（如 32-bit 偏移打包 `(cx + 0x4000000) * 0x8000000 + (cy + 0x4000000)` 校验安全整数范围，超范围回退字符串键 `cx + "," + cy`），消除负数与大跨度下的哈希碰撞。
  2. 保持 `createSpatialIndex` 对外接口完全不变，零额外依赖。
- **验收标准**：
  - 新增负坐标、对称坐标（如 `(1, -100003)` vs `(0, 0)`）及大跨度坐标单测，验证查询正确性与桶分布。

---

### Task 2.4：补齐 `venue-renderer` 与 `venue-three` 的自定义实体绘制扩展一致性
- **建议分支**：`feat/custom-entity-render-hooks`
- **涉及文件**：
  - `packages/venue-renderer/src/theme.ts`
  - `packages/venue-renderer/src/render.ts` / `layer.ts`
  - `packages/venue-three/src/index.ts`
- **现状问题**：
  - 2D 渲染钩子目前主要面向座位（`ViewerRenderHooks`），对于 `x-*` 自定义实体（如展位、门禁、电梯、配电箱、灯光架），宿主难以自定义 2D 图形绘制样式（图标、斜线填充、自定义边框）。
- **设计要求**：
  1. 在 `ViewerRenderHooks` 中增加可选 `drawEntity?: (ctx: EntityRenderContext) => boolean | void`（返回 `true` 表示接管绘制，返回 `false/void` 走默认轮廓绘制后叠加）。
  2. 确保 `venue-three` 对 `x-*` 自定义实体完整支持 `assetKey` + `assets` 外部 3D 模型注入、缺失资产时回退到 `outline + holes` 拉伸体，并补充回归测试。
- **验收标准**：
  - 新增 2D/3D 针对 `x-*` 实体的渲染/拾取回归测试，`npm run test:viewer-e2e` 与 `npm run verify` 通过。

---

## 阶段 3：长期架构演进与 1.0 准备（需分批评审后执行）

> 目标：解决双模型割裂、超大闭包文件与 3D 包产品化问题。建议每项先出简短 RFC 或在本目录补充验证探针，再分步重构。

### Task 3.1：拆分超大闭包含文件，提升可维护性与可测性
- **建议分支**：按文件独立开分支（`refactor/split-objects-editor`、`refactor/split-core-editor`、`refactor/split-interaction-editor`）
- **目标文件**：
  - `packages/venue-renderer/src/objects.ts`（789 行）→ 拆出 `objects-space-tools.ts`（测量/绘制/预置空间要素交互）与 `objects-keyboard.ts`（键盘微调与快捷键状态机）。
  - `packages/venue-core/src/editor.ts`（805 行）→ 拆出 `editor-bands.ts`（样式组管理与刷子涂色）、`editor-areas.ts`（楼层/区域增删改排序）、`editor-geometry-cache.ts`（`WeakMap` 几何缓存与统计）。
  - `packages/venue-interaction/src/editor.ts`（824 行）→ 按手势模式拆分子模块（框选/拖拽/旋转/手柄）。
- **硬性要求**：**纯重构不得改变任何对外行为**，同一提交内现有测试不得需要修改。

---

### Task 3.2：`@itagan/venue-three` 产品化与测试/预算纳管
- **建议分支**：`chore/venue-three-readiness`
- **涉及文件**：
  - `packages/venue-three/`
  - `tests/vitest/three.test.ts`（新建）
  - `reviews/budgets.json` / `tests/budgets.mjs`
  - `.github/workflows/ci.yml`
- **实施要求**：
  1. 为 `venue-three` 补齐 Vitest 单元测试（场景构建、隐藏图层过滤、不可拾取继承、`x-*` 自定义实体与孔洞拉伸、`patch` 增量改色、切层与 `dispose` 显存释放）。
  2. 将 `venue-three` 产物 gzip 体积纳入 `budgets.json` 监控。
  3. 明确 `venue-three` 的公开文档能力矩阵（标注已支持与暂不支持的 2D/3D 差异，如 `text`、`boundary`、仅单轴 Y 旋转等）。

---

### Task 3.3：探索 `Plan` 与 `VenueDocument` 的统一参数化演进（1.0 预研）
- **建议分支**：`docs/unified-document-rfc`（先文档，不改代码）
- **核心议题**：
  - 评估在 `VenueEntity` 上引入可选 `parametric?: { generator: "rows" | "table" | "fan" | "ellipse" | "stadium"; params: Record<string, ExtensionValue> }` 的可行性，使 `VenueDocument` 既能作为发布态消费快照，又能保留参数化重算元数据，逐步消解 `Plan` 与 `VenueDocument` 的双轨编辑割裂。
  - 输出兼容性评估、对 `easy-events` 与 `smart-seating-platform` 两个下游项目的迁移成本分析，确认后再排期实施。

---

## 执行排期与检查清单

| 批次 | 包含任务 | 预计工作量 | 依赖关系 | 里程碑目标 |
| :--- | :--- | :--- | :--- | :--- |
| **Batch 1** | Task 1.1、Task 1.2 | 小 | 无 | 契约/异常/日志完全统一，`checkClearance` 性能达标 |
| **Batch 2** | Task 1.3 | 中 | 建议在 Batch 1 后 | Vitest 全仓覆盖率 ≥ 45%，核心纯逻辑包锁定阈值 |
| **Batch 3** | Task 2.1、Task 2.3 | 小 | 无 | `extension.fields` 支持结构化元数据，空间索引无哈希碰撞 |
| **Batch 4** | Task 2.2、Task 2.4 | 中大 | Task 2.1 | 具备多楼层避障寻路原语与 2D/3D 自定义实体扩展闭环 |
| **Batch 5** | Task 3.1、Task 3.2、Task 3.3 | 大 | Batch 1–4 | 超大文件拆分完成、`venue-three` 产品化、输出 1.0 统一模型 RFC |

> **AI 代理交付检查单**（每完成一个 Task 后在 PR / 汇报中必须附上）：
> 1. 变更分支名、修改文件清单与核心设计说明；
> 2. `npm run lint`、`npm run format:check`、`npm run verify`（及 `npm run test:viewer-e2e` 若适用）的真实通过结果；
> 3. 新增/更新的测试用例列表及覆盖率变化；
> 4. 是否触发 `reviews/budgets.json` 体积或性能变化。
