# 智能排座算法与规则配置指南

`@itagan/venue-seating` 是完全独立于画布的纯算法与求解模块（同时包含排座预设工厂），提供：

- **演出连座滑窗**：`contiguousRun`
- **会议人席分配与耦合约束**：`solveAllocation`、`adjacentRun`、`validatePreview`
- **可行性预检与无解诊断**：`diagnoseAllocation`、`solveWithDiagnostics`
- **多线程与远程求解**：`createWorkerSolver`、`solveWorkerJob`、`createRemoteSolver`（详见 [Worker 与异步计算指南](./worker)）
- **查座索引**：`createLookup`（详见 [查座、搜索与空间定位指南](./lookup)）

[排座预设工厂](/reference/presets) 由同版本的 `@itagan/venue-seating` 提供。生成编辑块时使用 Plan 绘图单位，直接生成空间实体时使用米。下例在每绘图单位 0.03 米时生成等直径的圆桌。

```ts
import { createRoundTable, createRoundTableEntity } from "@itagan/venue-seating"

const preset = createRoundTable({ name: "A", diameter: 60, seats: 8 })
const entity = createRoundTableEntity({ id: "a", floorId: "f", name: "A", diameter: 1.8 })
```

## 一、演出连座推荐（`contiguousRun`）

```ts
import { contiguousRun } from "@itagan/venue-seating";

// 输入必须按物理顺序排列；相邻关系由宿主按过道、断列、排号显式定义
declare const availableSeats: readonly {
  id: string;
  index: number;
  aisleBefore: boolean;
  scoreCost: number;
  tier: string;
}[];
const pair = contiguousRun(
  availableSeats,
  2,
  (a, b) => b.index === a.index + 1 && !b.aisleBefore,
  (s) => s.scoreCost,
  (group) => group.every((s) => s.tier === group[0].tier), // 可选整组校验
);
```

- 复杂度：单轮滑窗扫描 O(n)（调用方预处理排序 O(n log n)）。
- 无法满足数量或 `accept` 条件时返回空数组 `[]`。

## 二、会议智能排座请求与约束模型

```ts
interface AllocationRequest {
  revision: string; // 绑定几何、人员、规则与当前分配版本
  people: readonly string[];
  seats: readonly string[];
  locked?: readonly Assignment[]; // 人工锁定（必须同样出现在 candidates 中）
  priority?: readonly string[];   // 同已排人数下优先满足的人员名单
  rules?: SeatingRules;
  candidates: readonly (Assignment & { cost: number })[]; // cost 为非负整数
}

interface SeatingRules {
  tableBySeat: Readonly<Record<string, string>>;
  limits?: readonly { table: string; people: readonly string[]; max: number }[];
  pairs: readonly TableRule[]; // together / apart / adjacent / nonadjacent
  neighbors?: readonly (readonly [string, string])[]; // 显式无向邻接图
}
```

### 优化目标顺序

求解器严格按以下字典序优化：

1. **最大化已排总人数**
2. **最大化 `priority` 优先名单中已排人数**
3. **最小化总代价 `cost`**

### 四类人员关系约束（`TableRule.kind`）

| `kind` | 语义 | 前置条件 |
|---|---|---|
| `"together"` | 两人同桌（`tableBySeat` 值相同） | 双方均获席位时生效 |
| `"apart"` | 两人分桌（`tableBySeat` 值不同） | 双方均获席位时生效 |
| `"adjacent"` | 两人坐在显式邻接的席位上 | 必须在 `rules.neighbors` 提供无向边 |
| `"nonadjacent"` | 两人不得相邻 | 必须在 `rules.neighbors` 提供无向边 |

使用 `adjacentRun(["p1", "p2", "p3"])` 可快速生成有序多人的无向邻接链（允许整链反向，按过道在 `neighbors` 中断开即可）。

::: warning 重要语义提示
- 禁止用座号相减自动推断跨过道邻接，必须由宿主显式传入 `rules.neighbors`。
- 所有 `pairs` 约束仅在**双方均获席位**时检查。若业务要求“整组必须全部入座”，宿主必须在拿到预览后检查 `complete === true` 或 `unassigned.length === 0`。
- 禁用席位和不合资格人员应在构造 `candidates` 前剔除；未列出的组合禁止分配。
:::

## 三、求解器内部算法分层（按实际实现）

SDK 按输入特征自动选择最快且可证明最优的路径，全部结果返回前均经过完整约束复验：

1. **直接路径 / 单位容量最小费用最大流**：无竞争最低代价直接分配；无耦合关系时使用残量图最小费用最大流（支持反向边调座）。
2. **锁定剪枝与并查集分治**：按共享候选席和耦合规则拆分为独立连通分量，逐块求解后汇总复核。
3. **互斥双座整数拍卖算法（`pair-matching.ts`）**：当所有人员和邻接席位可划分为互斥对时，合并正反朝向并用放大 `(n+1)` 倍的整数拍卖算法处理高冲突争抢，达到原始整数最优值。
4. **多人连座窗口下界求解（`runs.ts`）**：针对人员链与席位路径枚举正反向窗口，利用间隔 `k` 的互斥约束求解成本下界，验证无重叠且满足全部规则后直接返回。
5. **冲突分支搜索兜底**：以上快速路径不适用或无法证明最优时，按违反的桌组关系缩小候选集并剪枝。

::: warning 性能边界与最坏情况
- **最坏情况**：单一密集耦合大图、重叠邻接图、环形桌全员约束或无解输入在最坏情况下仍呈**指数增长**，必须设置 `timeoutMs` 和 `AbortSignal` 并放入 Worker 执行。
- `TimeoutError` **不代表**问题无解；未排原因也不构成全局不可行证明。
:::

## 四、预检、无解诊断与提交前复验

```ts
import {
  diagnoseAllocation,
  solveWithDiagnostics,
  validatePreview,
} from "@itagan/venue-seating";

// 1. 廉价预检（返回空数组不代表一定可行）
const witnesses = diagnoseAllocation(request);

// 2. 求解 + 全员可行性诊断
const { complete, preview, witnesses: after } = await solveWithDiagnostics(request, {
  signal: controller.signal,
  timeoutMs: 3000,
});

// 3. 提交前必须用“最新”请求重验修订、分配唯一性、锁定与成本
validatePreview(latestRequest, preview);
```

`AllocationWitness.reason` 可能取值：

- `"no-candidate"`：存在无合法候选席位的人员
- `"capacity"`：可用总席位数不足
- `"subset-capacity"`：部分人员的候选并集容量不足
- `"reserved"`：锁定席位冲突或被占用
- `"no-adjacent-edge"`：要求相邻但图中无可用邻接边
- `"quota"`：硬性桌组配额 `limits` 导致无法全部排入
- `"combined"`：局部证据不足以单独解释，属于组合约束冲突（不承诺最小冲突集）

## 可插拔求解后端（`createSolverRegistry`）

宿主可通过 `createSolverRegistry()` 注册自定义求解后端（如启发式、WASM、CP-SAT 或远程微服务），按 `priority`（降序，默认 `0`）与 `supports(input)` 自动路由，无匹配时回退至内置 `solveAllocation`：

```ts
import { createSolverRegistry, solveWithDiagnostics } from "@itagan/venue-seating";

const registry = createSolverRegistry();
registry.register({
  id: "custom-heuristic",
  priority: 10,
  supports: (req) => (req.rules?.limits?.length ?? 0) > 0,
  solve: myHeuristicSolver,
});

const preview = await registry.solve(request);
// 也可以直接传入 solveWithDiagnostics 获取不可行诊断
const diag = await solveWithDiagnostics(request, undefined, registry.solve);
```

每次 `registry.solve` 都会克隆输入快照，并在返回前强制执行 `validatePreview`，确保自定义后端不会返回过期修订或违反约束的结果。

## 完整示例

<<< ../../examples/docs/allocation.ts

## 交叉引用

- [Worker 与异步计算指南](./worker)
- [查座、搜索与空间定位指南](./lookup)
- [会议会场及智能排座完整接入案例](./meeting-case)
- [逐入口 API 声明：@itagan/venue-seating](/reference/presets)

## 自定义求解器的读写边界（0.50 开发中）

注册表保留 `builtin:default`。使用非空唯一 ID、有限优先级以及可调用的 supports 和 solve。注册时记录方法及接收者，保留类实例内部状态。若要更换方法或优先级，需先注销再注册。select 返回冻结的描述对象，通过其 solve 也会校验结果。

supports 每次获得独立请求副本。自定义求解器可以在工作副本上排序或修改候选项。注册表和 solveWithDiagnostics 使用独立保存的请求核对返回值，检查修订、候选关系、锁定、分配完整性、代价和规则。返回的预览与插件对象分离。请求和返回数据须能被 structuredClone 复制。大量候选项或多级后端会增加复制成本，宜使用 candidateBlocks。结果通过校验只能证明符合所给约束，不能证明自定义求解器给出了全局最优解。实际采纳时仍须由宿主确认当前权限和修订。
