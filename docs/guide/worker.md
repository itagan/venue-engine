# Worker 与异步计算指南

对于包含数千名人员或密集耦合约束的排座请求，在主线程直接调用 `solveAllocation` 会阻塞 UI 渲染，且在最坏情况下可能出现长时间搜索。`@itagan/venue-seating` 提供 Web Worker 客户端、Worker 执行入口以及远程求解传输适配器。

## 一、浏览器 Web Worker 接入

### 1. 创建 Worker 入口文件

以下代码摘自 `examples/docs/solver.worker.ts`：

<<< ../../examples/docs/solver.worker.ts

### 2. 在宿主主线程调用

以下代码摘自 `examples/docs/async.ts`：

<<< ../../examples/docs/async.ts

### 线程生命周期与独占约束

- **独占 Worker**：`createWorkerSolver(factory)` 在同一时刻只给一个请求分配一个独占 Worker；每个请求结束（成功、超时、取消或异常）都会立即终止/释放对应 Worker。
- **并发控制**：SDK 内部**不维护线程池上限**，宿主应根据设备核心数自行限制同时发起的求解任务数。
- **取消与超时**：`timeoutMs` 到达或 `AbortSignal` 触发时，Promise 会拒绝（如 `TimeoutError`），**但这不代表问题无解**。
- **提交前重验**：由于求解是异步的，返回结果时几何/名单/规则修订可能已过期，必须用最新请求调用 `validatePreview(latestRequest, result)`。

## 二、远程独立求解服务（`createRemoteSolver`）

当问题规模超过浏览器单线程预算时，可接入服务端求解节点。`createRemoteSolver` 接受宿主注入的传输函数（可使用自有鉴权、网关与请求头）：

```ts
import { createRemoteSolver, validatePreview } from "@itagan/venue-seating";

const remoteSolve = createRemoteSolver(async (input, signal) => {
  const res = await fetch("/api/solver/solve", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok) throw new Error(`求解服务错误: ${res.status}`);
  return res.json();
});

const preview = await remoteSolve(request, { timeoutMs: 3000 });
validatePreview(latestRequest, preview);
```

`createRemoteSolver` 在收到响应后会自动复验修订、分配唯一性、成本与约束。

## 三、仓库内置本地服务示例（`examples/solver/server.mjs`）

仓库附带一个仅供**本机 Node 测试**的参考服务示例：

- 默认仅监听 `127.0.0.1:8787`，接口 `POST /solve`。
- 限制：请求体上限 **4 MiB**、最多 **2 个并发任务**、单次求解时限 **3 秒**。
- 安全限制：拒绝携带 `Origin` 请求头的浏览器跨域请求。
- **生产提示**：该示例不包含鉴权、跨用户并发锁、修订比对或发布事务，**禁止直接暴露至公网**。

## 交叉引用

- [智能排座算法与规则配置指南](./seating)
- [会议会场及智能排座完整接入案例](./meeting-case)
- [常见问题及故障排查](./troubleshooting)

## Worker 池化与并发取消

默认每个请求独占一个 Worker。高频小请求可启用复用与排队上限：

```ts
const solver = createWorkerSolver(() => new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" }), {
  poolSize: 2,
  maxConcurrency: 2,
  maxQueue: 8,
})

// 实时观察在途与排队任务数
console.log(solver.inFlight, solver.pending)

// 用户快速修改参数/规则时，取消尚未执行的排队任务（返回取消条数）
const dropped = solver.cancelPending("superseded")

// 页面卸载时
solver.dispose()
```

- `pending` / `inFlight` 为实时只读 getter，反映当前排队与执行中的任务数。
- `cancelPending(reason?)` 立即拒绝所有排队中的任务且不占用执行槽位，已在途的任务可通过各自的 `AbortSignal` 取消。
- 仅成功完成（或求解器正常返回错误）的 Worker 回到空闲池，最多保留 `poolSize` 个。
- 超时、取消、异常、响应无法解析的 Worker 一律终止，不会复用。
- `dispose()` 后再调用会抛出 `DISPOSED`。

## 稀疏候选

大规模场景无需传输完整的笛卡尔积，可使用 `candidateBlocks`：

```ts
const request = {
  revision, people, seats,
  candidates: [],
  candidateBlocks: [{ personIds: groupA, seatIds: zoneA, cost: 1 }],
}
```

求解前由 `expandCandidates()` 展开，展开后总数不得超过 `MAX_EXPANDED_CANDIDATES`。块与显式 `candidates` 重复同一人座组合会报错。

## 0.37 负载与采纳

默认最多同时运行 2 个 Worker、排队 8 个任务、等待 5000 ms。空闲复用仍默认关闭。旧配置 maxConcurrency 为 0 或 maxQueue 为 Infinity 时，改为正整数并发和非负整数队列长度。maxQueue 为 0 时繁忙即拒绝。队满返回 CONFLICT，释放槽位后可重新提交。queueTimeoutMs 单独控制等待，timeoutMs 从派发起控制执行。两种超时均为 TimeoutError，排队超时不会创建 Worker。入队复制普通数据，避免宿主原地修改改变已提交请求。

业务可直接沿用覆盖所有输入的 revision。独立管理多个修订时，从 @itagan/venue-seating 导入 allocationRevision 和 validatePreview。

```ts
const revision = allocationRevision({ geometry, people, locks, rules })
const candidate = await solver({ ...input, revision }, { signal })
validatePreview(currentRequest(), candidate)
```

每个字段使用非空字符串。计价、优先级和可用性变更也要递增对应修订。采纳时读取实时请求，服务端在同一事务内复核。远程后端原样回传 revision。diagnoseAllocation 可说明候选缺失、预留、容量和耦合约束，超时不代表不可行。
