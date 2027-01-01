# 会议会场及智能排座完整接入案例

会务会场是 SDK 的重点打磨方向之一。以真实房间、区域、桌椅与通道为布局基础，将参会人规则和人员分配保留在宿主，可支持剧院式、课桌式、圆桌及混合式空间。

[智能会场排座平台开源仓库](https://github.com/itagan/smart-seating-platform) · [PC 会场管理](https://itagan.github.io/smart-seating-platform/) · [H5 现场查座](https://itagan.github.io/smart-seating-platform/h5/)。两个静态演示各自使用模拟数据。

本案例演示如何将 `@itagan/venue-engine`、`@itagan/venue-seating` 与 `@itagan/venue-three` 接入会议会场编排与智能排座业务：

- 使用 `mountObjectEditor` 实现宿主持有确认态的二维受控编辑
- 使用 `diagnoseAllocation` + `solveWithDiagnostics`（或 `createWorkerSolver`）完成带过道断开、同桌、分桌、限额和邻座规则的排座预览
- 使用 `createLookup` 实现重号安全、NFKC 归一化的查座与跨楼层定位
- 使用 `createThreeEditor` + `createTransformHandles` 完成多选与单席/桌板组件级编辑

## 一、排座与查座完整示例

<<< ../../examples/docs/allocation.ts

## 二、典型接入流程

1. **场地投影**：会务宿主通过自有适配器将会议房间、桌椅、障碍、走廊按米制坐标投影为 `VenueDocument`，**不嵌入人员姓名、部门级别等业务字段**。
2. **二维编辑**：挂载 `mountObjectEditor`，仅在 `document` 几何变化时递增 `geometryRevision`；选择态变化复用同一修订以跳过重投影。
3. **后台智能排座**：
   - 将当前几何、名单、规则和已锁分配拼成 `request.revision`。
   - 在主线程用 `createWorkerSolver` 创建客户端，将求解交给 Worker（详见 [Worker 与异步计算指南](./worker)）。
   - 拿到预览后向用户展示已排名单与未排诊断（`witnesses`），并在正式确认提交前用**最新请求**执行 `validatePreview(latestRequest, preview)`。
4. **查座与双视图定位**：用 `createLookup` 构建索引，用户选中唯一 `seatId` 后同步调用 `viewer2d.focusSeat(seatId)` 与 `viewer3d.focus(seatId)`。
5. **三维手柄与冲突核对**：将 `handles.command` 交由草稿会话提交；遇到修订冲突时调用 `reviewSceneCommand` 生成新预览等待用户核对，绝不自动覆盖他人变更。

## 三、采纳前检查

- 人员名单或座位布局在求解期间发生变化时，废弃旧预览。重新生成候选和请求修订。
- 允许重名，搜索结果先显示楼层、区域、排号和座号。用户确认后按稳定 ID 定位。
- 超时、取消和无解分别处理。失败时保留上次已确认的分配，避免把空结果写回服务端。

## 交叉引用

- [智能排座算法与规则配置指南](./seating)
- [Worker 与异步计算指南](./worker)
- [查座、搜索与空间定位指南](./lookup)
- [二维三维协同开发指南](./sync-2d-3d)
