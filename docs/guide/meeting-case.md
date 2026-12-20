# 会议会场及智能排座完整接入案例

本案例演示如何将 `@itagan/venue-engine` 与 `@itagan/venue-three` 接入会议会场编排与智能排座业务（对应临时联调应用 `smart-seating-platform` 的验证模式）：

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
   - 优先在 Web Worker 中调用 `createWorkerSolver`（详见 [Worker 与异步计算指南](./worker)）。
   - 拿到预览后向用户展示已排名单与未排诊断（`witnesses`），并在正式确认提交前用**最新请求**执行 `validatePreview(latestRequest, preview)`。
4. **查座与双视图定位**：用 `createLookup` 构建索引，用户选中唯一 `seatId` 后同步调用 `viewer2d.focusSeat(seatId)` 与 `viewer3d.focus(seatId)`。
5. **三维手柄与冲突核对**：将 `handles.command` 交由草稿会话提交；遇到修订冲突时调用 `reviewSceneCommand` 生成新预览等待用户核对，绝不自动覆盖他人变更。

## 三、`smart-seating-platform` 临时工作树验证范围与限制

在 0.2 至 0.8 七轮本地联调中，会议管理端仅在相邻 `.sdk-local/smart-seating-platform` 临时工作树（`test/sdk-local-02` 分支）中验证：

- **已验证能力**：
  - 管理端 53 个测试文件、303 项单元测试，常规构建、Sites 构建与 Pixi 构建通过。
  - 47 席会场六类桌椅查座与同源 `seatId` 校验、三人连座及每桌限两人冲突诊断。
  - 万人二维编辑样本（1440×900 SwiftShader）拖动帧间隔 P95 约 `16.7 ms`。
  - 三维工作台通过 `Shift` 跨对象多选、`Alt` 点击座位/桌板、`createTransformHandles` 绕公共中心旋转 10°、撤销和冲突核对。
- **模拟范围与未上线边界**：
  - 三维组件级位置、批量绕公共轴旋转和冲突核对仅在**本地模拟草稿服务**中跑通，刷新页面后状态重置。
  - 正式后端服务仍需扩展上述字段、原子事务、权限校验与幂等回执。

## 交叉引用

- [智能排座算法与规则配置指南](./seating)
- [Worker 与异步计算指南](./worker)
- [查座、搜索与空间定位指南](./lookup)
- [二维三维协同开发指南](./sync-2d-3d)
