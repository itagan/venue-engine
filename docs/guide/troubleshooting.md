# 常见问题及故障排查

## 1. 本地覆盖安装同版本 `.tgz` 后，浏览器仍运行旧代码

**原因**：Vite 依赖预打包缓存（`node_modules/.vite`）或浏览器 ESM 缓存命中了旧模块。

**解决方案**：

- 重启开发服务器并携带 `--force`，或手动删除 `node_modules/.vite`。
- 在联调环境为 SDK 入口附加版本查询参数，或使用仓库的 `bash tests/refresh-local.sh`。

## 2. `createVisualFeed.push()` 返回 `"resync"`

**原因**：收到的增量包 `revision` 与本地期望的 `feed.revision + 1` 不连续（中间发生丢包或断线重连）。

**解决方案**：立即暂停应用增量，向服务端拉取不低于缺口最高版本的**权威全量快照**，然后调用 `feed.push(fullBatch, true)` 重置基线。切勿强行修改 `revision` 跳过检查。

## 3. `diffVenueDocuments()` 报告 `seats.orphaned` 非空

**原因**：新几何修订删除了业务仍引用的席位 ID（例如已售门票、已锁订单、已分配参会者）。

**解决方案**：检查改排操作是否丢失了 `seatIds` 映射。若确实需要下线这些席位，必须在发布新版本前完成退票/改签/重新分配，禁止忽略 `orphaned` 强制上线。

## 4. 排座求解器抛出 `TimeoutError`

**原因**：复杂耦合规则（密集同桌/分桌/相邻/重叠邻接图）在有限时间内未完成搜索，或 `timeoutMs` 设置过小。

**解决方案**：

- `TimeoutError` **不代表问题无解**。
- 先调用 `diagnoseAllocation(request)` 检查是否存在显然的局部冲突（容量不足、无邻接边、锁定冲突等）。
- 确保求解在 Web Worker 或远程节点执行，避免阻塞主线程。

## 5. `createAssemblyIndex.plan()` 贴边拖动也被判为碰撞

**原因**：

- 默认碰撞判定为**闭合轮廓**，接触边缘也计为碰撞。
- 启用 `continuous: true` 时，如果二分细化达到深度 20 或 512 节点仍无法排除风险，SDK 会**保守按碰撞处理**（`reason: "path"`、`swept: true`）。
- 启用 `seatRadius` 与 `seatClearance` 后，席位周围会外扩额外净距。

**解决方案**：检查 `collisions` 数组中的 `reason`、`partId`、`seatId` 与 `swept` 字段，适当放宽 `roomMargin` 或在最终提交时按业务容差决定是否拦截。

## 6. 桌面端文字或总览边缘突然变模糊

**原因**：`renderProfile: "auto"` 使用触控能力做启发式判断，带触控屏的桌面笔记本在 ≥10,000 席时会触发 `compact` 模式（关闭 MSAA，绘制缓冲限制为 CSS 1x，总览纹理长边降至 1280 px）。

**解决方案**：在确定为高性能桌面设备的场景下，显式传入 `renderProfile: "quality"`。

## 7. WebGL 上下文丢失后画布空白

**原因**：移动端显存压力、系统切后台回收或无头渲染限制导致 WebGL 上下文丢失。

**解决方案**：监听 `onContextLost`、`onContextRestored` 和 `onRenderError`。SDK 会自动暂停绘制并在恢复后用最新状态重建缓存；建议设定超时（如 2.5 秒），超时未恢复时自动切换为纯列表选座并保留用户已选席位。

## 8. `reviewSceneCommand()` 拒绝自动重提

**原因**：冲突后的最新快照修改了受影响实体、所属席位，或包含结构操作（`objects` / `groups`），或者因字段顺序/序列化差异触发了保守校验。

**解决方案**：提示用户查看最新场馆状态并重新编辑提交，切勿绕过核对强制覆盖服务端修订。

## 9. `docs:sync` / `docs:build` 报告 `./space` 缺失

**原因**：`./space` 入口已在 `package.json`、`vite.config.ts`、`rollup.types.mjs` 与 `tests/docs-reference.mjs` 中配置，源码为 `src/space.ts` 与 `src/solid.ts`。出现该报错通常是尚未构建 `dist`，或 `src/space.ts` 被误删。

**解决方案**：确认 `packages/venue-engine/src/space.ts` 存在，先执行 `npm run build`，再运行 `npm run docs:sync && npm run docs:check`。

## 10. 双应用联调基线说明

`easy-events` 与 `smart-seating-platform` 均已纳入 `venue-engine` 本地 `.tgz` 联调与回归门禁；若切换本地版本，请确保双应用工作区内全部 `package.json` 指向同一版本包并清除 `node_modules/.vite` 缓存。

## 11. `mountThreeVenue` 覆盖层与资源释放

- **业务节点挂载**：动态大屏（`CanvasTexture`）等自定义 3D 节点请挂载到 `mount.overlayGroup` 而非 `mount.scene`；`mount.update(doc)` 期间会自动保留该分组，`mount.dispose()` 会将分组移除并 `clear()`。
- **宿主纹理/材质释放**：`mount.dispose()` 仅释放 SDK 自建资源，宿主注入的 `CanvasTexture`、自定义 `Material` / `BufferGeometry` 仍需在宿主卸载时显式调用 `dispose()`。
- **Worker 取消风暴**：高频调参时优先调用 `solver.cancelPending("superseded")` 清理排队任务，已入池的执行中任务配合 `AbortSignal` 取消。

## 结构化错误码（`VenueError`）

`@itagan/venue-engine` 与 `@itagan/venue-engine/scene` 导出 `VenueError`（继承 `Error`）与类型守卫 `isVenueError(err, code?)`，宿主应优先通过 `err.code` 分流提示或映射多语言文案，避免依赖自然语言字符串匹配：

| `code` | 含义 |
|---|---|
| `INVALID_DOCUMENT` | `VenueDocument` 校验失败（坐标系、楼层、图层、底图、实体、席位或组森林非法） |
| `INVALID_ARGUMENT` | 传入参数越界或格式非法（含参数化席位超 `MAX_PARAMETRIC_SEATS`、已结束事务调用 `preview`/`commit` 等） |
| `CONFLICT` | 状态冲突（如退休座位 ID 冲突、`beginTransaction` 活跃期间并发 `edit`/`undo`/`redo`、删除含席位实体） |
| `UNKNOWN_FLOOR` | 指定的 `floorId` 不存在 |
| `UNKNOWN_ENTITY` | 指定的实体或对象 ID 不存在 |
| `UNKNOWN_SEAT` | 指定的 `seatId` 不存在 |
| `ENTITY_LOCKED` / `PART_LOCKED` / `SEAT_LOCKED` | 目标实体、子件、席位或目标写入图层处于锁定状态，整笔命令拒绝 |
| `REVISION_MISMATCH` | `documentId` 或 `geometryRevision` 不匹配 |
| `SNAPSHOT_INVALID` | 快照 JSON 格式或版本非法 |
| `EXTENSION_INVALID` | 扩展键或绘制工具定义重复/非法 |
| `DISPOSED` | 实例已释放（`dispose()` / `destroy()` 后再次调用） |

> `0.18` 起，关键路径的 `VenueError.context` 携带机器可读的结构化上下文（如 `entityId`、`seatId`、`partId`、`layerId`、`generator`、`limit`、`baseRevision`、`currentRevision`、`floorId`），宿主可直接用于精准提示与监控聚合；配合 `createVenueErrorFormatter` / `formatVenueError` 可按错误码本地化文案。
