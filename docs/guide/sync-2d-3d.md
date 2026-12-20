# 二维三维协同开发指南

`@itagan/venue-engine` 的核心优势之一是二维（PixiJS）和三维（Three.js）共享同一份不可变 `SceneSnapshot`、同一套世界坐标系和同一套 `SceneCommand`。

## 一、单一数据源模型

```text
                SceneSnapshot (documentId + geometryRevision)
                   │                                  │
        createPixiViewer / mountObjectEditor   createThreeVenue / createThreeEditor
                   │                                  │
          selection (seatId[])              pick() -> { floorId, entityId, seatId?, partId? }
```

- **绝对禁止**为 2D 和 3D 各自维护一份独立的可写草稿。
- 任意一端发起的位姿、对象、组件或组合变更，都应产出 `SceneCommand`，通过唯一会话（`createSceneSession` 或宿主服务端草稿服务）提交并生成新的 `geometryRevision`，再把同一份快照分发给两个渲染器。

## 二、坐标系对齐验证

| 维度 | `VenueDocument`（共享约定） | 2D PixiJS | 3D Three.js |
|---|---|---|---|
| 水平轴 | X 向右、Z 向下/向南 | x = X、y = Z | x = X、z = Z |
| 高度轴 | Y 向上（米） | 仅用于楼层过滤 | y = Y + floor.elevation |
| 水平旋转 | 顺时针角度（度） | 顺时针旋转 | `clockwiseDegToYawRad(deg)` |

> 切换视图前，用 `query.focusSeat(seatId)`（无界面）与 `viewer3d.focus(seatId)` 对拍同一批旋转圆桌与跨楼层席位，确保世界坐标误差 `< 1e-6` 米。

## 三、选择态与焦点双向联动

```ts
// 2D 点击 → 3D 聚焦
const off2d = viewer2d.onPick((seatId) => {
  hostState.setSelection([seatId]);
  const pos = viewer3d.focus(seatId);
  camera.lookAt(pos);
});

// 3D 射线拾取 → 2D 聚焦高亮
function onCanvasPointerDown(event: PointerEvent) {
  updateRaycaster(event);
  const hit = viewer3d.pick(raycaster);
  if (hit?.seatId) {
    hostState.setSelection([hit.seatId]);
    viewer2d.focusSeat(hit.seatId);
    viewer2d.select([hit.seatId]);
  }
}
```

## 四、WebGL 上下文丢失与降级策略

移动端或软件渲染环境下，3D / 2D WebGL 上下文可能随时丢失。建议采用分级降级策略：

| 场景 | 推荐降级方案 |
|---|---|
| 2D 查看器 `onContextLost` | 暂停绘制并保留已选席位；等待 `onContextRestored`（如 H5 示例 2.5 秒超时未恢复则切至纯列表选座并保留购物车） |
| 3D 工作台 WebGL 不可用或上下文丢失 | 自动卸载 3D 画布，无缝退回二维 PixiJS 或 SVG 编辑视图，保留当前 `SceneSnapshot` 与选择态 |

## 五、临时业务接入验证范围（模拟环境）

在 0.8 验收中，`smart-seating-platform` 临时工作树已验证：

- 三维工作台通过 `Shift` 跨对象多选、`Alt` 点击座位/桌板、`createTransformHandles` 绕公共中心旋转 10°、撤销归位。
- 模拟其他对象发生修订变更时，通过 `reviewSceneCommand` 弹出核对提示；同一对象变更时拒绝覆盖。
- **未上线范围**：正式后端协议尚未支持组件级局部位置、批量绕公共轴旋转和原子多端同步，刷新页面后模拟服务重置。

## 交叉引用

- [三维 SDK 开发指南](./three)
- [命令系统、撤销重做及历史记录](./commands)
- [持久化、版本迁移及并发修订指南](./persistence)
