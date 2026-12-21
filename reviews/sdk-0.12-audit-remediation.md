# venue-engine 0.12 审计缺陷修复与收尾任务清单

- **审计基线**：`1cd6d6b`（对应 `reviews/sdk-0.12-optimization-plan.md` 首轮执行结果）
- **适用对象**：自动化编码代理（AI Coding Agent）
- **执行原则**：严格遵守 `CONTRIBUTING.md`（每条 Fix/Refactor 独立开分支、`--no-ff` 合并、零 `any`、零 `@ts-*`、零 `console.*`、统一 `VenueError`、不放宽预算掩盖体积回归）。

---

## 必跑门禁（每条分支合并前必须全通过）

```bash
npm run lint
npm run format:check
npm run verify
npm run test:coverage
npm run test:viewer-e2e   # 涉及 venue-renderer / venue-interaction 时必跑
```

---

## Fix 1（P1，最高优先级）：修复 `checkClearance`、`routing.ts` 与 `drawing.ts` 运行时与算法缺陷

- **分支名**：`fix/clearance-routing-and-freeze`
- **涉及文件**：
  - `packages/venue-engine/src/space.ts`
  - `packages/venue-engine/src/routing.ts`
  - `packages/venue-engine/src/drawing.ts`
  - `tests/vitest/space.test.ts`
  - `tests/vitest/routing.test.ts`
  - `tests/vitest/extension-fields.test.ts`

### 1.1 修复 `checkClearance` 圆形 `SpatialVolume` 崩溃
- **问题位置**：`packages/venue-engine/src/space.ts:343`
- **根因**：直接调用 `bounds(volumes[idx].shape.polygon)`。当圆形 `Solid`（`shape.radius !== undefined`）携带空 `polygon: []`（如 `assembly.ts:323` 的座位圆形体积）且 `volumes.length > 32` 进入空间索引分支时，`bounds([])` 返回 `Infinity/-Infinity`，触发 `createSpatialIndex` 抛出 `VenueError("INVALID_ARGUMENT", "非有限坐标")`。
- **修复要求**：
  - 新增辅助函数 `volumeBounds(shape: Solid)`：当 `shape.radius !== undefined` 时返回 `{ minX: shape.center.x - r, maxX: shape.center.x + r, minY: shape.center.z - r, maxY: shape.center.z + r }`，否则返回 `bounds(shape.polygon)`。
  - 在 `checkClearance` 构建 `entries` 时改用 `volumeBounds(volumes[idx].shape)`。
- **必补单测**（`tests/vitest/space.test.ts`）：
  - 构造 `> 40` 个带 `radius` 且 `polygon: []` 的圆形 `SpatialVolume`，验证 `checkClearance` 不抛错且与朴素两两比较结果完全一致。

### 1.2 修复 `routing.ts` 三处算法与边界缺陷
- **问题位置**：`packages/venue-engine/src/routing.ts`（第 127、266、311、318、497 行附近）
- **修复要求**：
  1. **A* 启发式可采纳性（第 266、318 行）**：
     - 将启发式系数 `* 0.5` 改为 `* Math.min(1, corridorWeight)`（将 `corridorWeight` 传入 `runAStar` 或挂在 `FloorGrid` 上），确保 `corridorWeight < 0.5` 时不高估代价、不破坏最优性，且 `corridorWeight = 1` 时不过度扩展节点。
  2. **禁止对角线斜穿障碍物拐角（第 311 行）**：
     - 将 `if (blocked[cr * cols + nc] && blocked[nr * cols + cc]) continue;` 改为 **`||`**（`if (blocked[cr * cols + nc] || blocked[nr * cols + cc]) continue;`），避免路径斜穿柱子/墙角。
  3. **支持圆形障碍物（第 127 行 `shapeContains`）**：
     - 当 `s.radius !== undefined` 时，按欧氏距离 `Math.hypot(p.x - s.center.x, p.z - s.center.z) <= s.radius + 1e-9` 判定，而不是只查 `contains(s.polygon, p, s.holes)`。
  4. **多楼层多连接器保护**：
     - 在 `findRoute` 中对单层连接器端口数量设合理保护或将同层端口对之间的 `runAStar` 改为 Dijkstra 展开节点时的**按需懒计算（lazy evaluation + cache）**，避免连接器多时同步全对全 $O(K^2)$ 阻塞主线程。
- **必补单测**（`tests/vitest/routing.test.ts`）：
  - `corridorWeight: 0.2` 下验证路径仍选择最优走廊而非次优直路；
  - 验证路径不会斜穿单侧障碍物拐角；
  - 验证纯圆形障碍物（`radius` + 空 `polygon` 或圆桌实体）能正确绕行。

### 1.3 修复 `polygonDraft().finish()` 嵌套字段浅冻结问题
- **问题位置**：`packages/venue-engine/src/drawing.ts:69`
- **根因**：`const data = Object.freeze({ ...fields });` 仅冻结第一层，外部修改原入参中的嵌套对象或数组会污染已生成的 `VenueEntity.extension.fields`。
- **修复要求**：
  - 在校验 `isValidExtensionFields(fields)` 通过后，执行 `structuredClone(fields)` 并递归 `deepFreeze`（数组与普通对象均冻结）。
- **必补单测**（`tests/vitest/extension-fields.test.ts`）：
  - 传入含嵌套对象与数组的 `fields` 给 `polygonDraft().finish(...)`，修改外部原对象后断言生成实体的 `extension.fields` 未受影响，且直接修改嵌套属性在严格模式下抛出 `TypeError`。

---

## Fix 2（P2）：将寻路拆为独立子入口 `./routing`，恢复 `./scene` 体积预算

- **分支名**：`refactor/routing-subpath`
- **涉及文件**：
  - `packages/venue-engine/package.json`
  - `packages/venue-engine/vite.config.ts`
  - `packages/venue-engine/rollup.types.mjs`（如需要）
  - `packages/venue-engine/src/scene.ts`
  - `packages/venue-engine/src/routing.ts`
  - `reviews/budgets.json`
  - `tests/budgets.mjs` / `tests/sdk-pack.mjs`（若校验子入口列表）
- **问题背景**：
  - 首轮实现将 629 行的 `routing.ts` 直接挂到 `./scene` 导出，导致 `./scene` gzip 体积从 `24,251 B` 涨至 `27,870 B`（+15%），并直接调高了 `reviews/budgets.json`。
- **修复要求**：
  1. 在 `packages/venue-engine/package.json` 的 `exports` 中新增 `"./routing"` 子入口（`./dist/routing.js` + `./dist/routing.d.ts`），并在 `vite.config.ts` 的 `entry` 与 `CHECKED_ENTRIES` 中注册 `routing`（禁止引入 Pixi/renderer、core、placement、editor）。
  2. 从 `packages/venue-engine/src/scene.ts` 移除 `routing.ts` 的导出，使不需要寻路的宿主零额外体积成本。
  3. 同步更新 `tests/vitest/routing.test.ts` 和打包测试（如 `tests/sdk-pack.mjs`、`tests/docs-reference.mjs`）引用 `./routing`。
  4. 将 `reviews/budgets.json` 中的 `./scene` 恢复至 `~24251` 水平，并新增 `"./routing"` 的独立体积基线。
- **验收标准**：
  - `npm run verify`、`npm run test:pack`、`npm run test:budgets` 全部通过；`./scene` 体积回落至 25 KB 以下。

---

## Fix 3（P2）：补齐遗漏的核心单测并收紧覆盖率门禁

- **分支名**：`test/coverage-lift-phase2`
- **涉及文件**：
  - `tests/vitest/assembly.test.ts`（新建）
  - `tests/vitest/seating-solver.test.ts`（新建）
  - `vitest.config.ts`
- **问题背景**：
  - 当前全仓 Vitest 语句覆盖率仅 **19.17%**（距原计划目标 ≥ 45% 仍有差距），`assembly.ts`、`seating.ts`、`rules.ts`、`backends.ts`、`routing.ts`、`venue-three` 均未在 `vitest.config.ts` 中锁定阈值。
- **修复要求**：
  1. 新建 `tests/vitest/assembly.test.ts`：覆盖 `createAssemblyIndex` 的移动/旋转/网格吸附/对齐、房间边界约束、连续碰撞检测（`continuous: true`）、座位碰撞、保护区/堆叠策略、`avoid` 自动避让、以及 `toSpatialVolumes` / `checkEntitySightlines`。
  2. 新建 `tests/vitest/seating-solver.test.ts`：覆盖 `solveAllocation`（无冲突快路径、最小费用最大流竞争、优先级惩罚、`candidateBlocks` 展开）、`rules.ts`（`together`/`apart`/`adjacent`/`nonadjacent`、桌组人数限额 `limits`、`certifiedBlocks`、`solveTables` 分支定界）、`diagnoseAllocation` / `solveWithDiagnostics`、以及 `createSolverRegistry`。
  3. 在 `vitest.config.ts` 的 `coverage.thresholds` 中新增以下文件阈值（按实际实测值略留 2–3% 余量，不得低于下限）：
     - `packages/venue-engine/src/assembly.ts`（lines ≥ 75）
     - `packages/venue-engine/src/routing.ts`（lines ≥ 80）
     - `packages/venue-engine/src/seating.ts`（lines ≥ 75）
     - `packages/venue-engine/src/rules.ts`（lines ≥ 75）
     - `packages/venue-engine/src/backends.ts`（lines ≥ 90）
     - `packages/venue-three/src/index.ts`（lines ≥ 65，注意：若 `vitest.config.ts` 的 `exclude` 排除了 `**/index.ts`，请将 `venue-three/src/index.ts` 或核心实现抽至非 `index.ts` 文件以便纳入覆盖率统计！）
  4. 重新运行 `npm run test:coverage`，确认 `coverage/index.html` 中 `venue-three` 不再为 `0%`，且核心纯逻辑包覆盖率显著提升。

---

## Fix 4（P3，可选收尾）：补齐 `venue-three` 预算/文档与大文件实质拆分

> 若本轮排期紧张，Fix 1–3 为必做项；Fix 4 可作为下一批独立推进。

### 4.1 `venue-three` 体积预算与能力矩阵
- **分支名**：`chore/venue-three-budget-and-docs`
- **要求**：
  1. 在 `tests/budgets.mjs` 与 `reviews/budgets.json` 中纳入 `@itagan/venue-three` 构建产物（`packages/venue-three/dist/index.js`）的 gzip 体积基线监控。
  2. 在 `docs/`（如 `docs/guide/` 或 `packages/venue-three/README.md`）中补充 2D 与 3D 能力矩阵表，明确列出 `venue-three` 已支持的能力（多楼层、图层显隐、pickable 继承、`x-*` + `holes` 拉伸、`ThreeAsset` 注入、`patch` 增量改色、底图）与边界限制（跳过 `text`/`boundary`、仅绕 Y 轴单轴旋转）。

### 4.2 大文件实质职责拆分（纯重构，不改行为）
- **分支名**：按文件拆分为 `refactor/split-objects-space-tools`、`refactor/split-core-bands-areas`
- **要求**：
  1. 从 `packages/venue-renderer/src/objects.ts` 拆出 `objects-space-tools.ts`（测量、绘制、预置空间要素的 `beginSpace / moveSpace / endSpace`），使 `objects.ts` 降至 500 行以内。
  2. 从 `packages/venue-core/src/editor.ts` 拆出 `editor-bands.ts`（样式组增删重排与 `paint`/`applyBand`）与 `editor-areas.ts`（区域切换/新建/复制/删除/跨区移动），使 `editor.ts` 降至 550 行以内。
  3. 同步在 `CHANGELOG.md` 中补充 `drawing.ts` 默认 `kind` 从 `"stage"` 调整为 `"object"` 的变更说明，提醒下游排查。

---

## 交付汇报要求

每完成一条分支合并后，请汇报：
1. 分支名与提交哈希；
2. `npm run lint`、`npm run format:check`、`npm run verify`、`npm run test:coverage` 的实测输出摘要（含更新后的总覆盖率与各包覆盖率）；
3. `reviews/budgets.json` 中 `./scene` 与 `./routing` 的实测 gzip 字节数。
