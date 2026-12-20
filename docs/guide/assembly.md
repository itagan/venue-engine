# 组合、嵌套、吸附与碰撞检测指南

`@itagan/venue-engine/scene` 提供 `createAssemblyIndex(snapshot)`，用于在拖动、旋转、多选、嵌套组合场景下完成**网格吸附**、**边缘/中心对齐**、**房间边界检测**、**席位净距检测**、**连续扫掠碰撞**和**局部避让搜索**。

## 一、组合森林（`VenueGroup`）

组合保存在 `VenueDocument.groups` 中，只保存引用，不另存一份位姿（位姿仍由各实体持有）：

```ts
interface VenueGroup {
  id: string;
  name: string;
  members: string[]; // entityId 或子组 id
}
```

校验规则（在 `SceneCommand.groups` 提交、`restoreScene` 与 `createAssemblyIndex` 中强制执行）：

- 同楼层森林：同一组合及子组的所有展开实体必须位于同一楼层。
- 拒绝重复身份、多父引用、未知 ID、循环嵌套和空组。
- 通过 `SceneCommand.groups` 一次替换组合森林，传入 `[]` 即可解组。

## 二、创建索引与 `plan` 移动规划

每个不可变 `geometryRevision` 创建一次索引；拖动预览期间复用同一个索引实例，每次预览均从同一初始位姿出发：

```ts
import { createAssemblyIndex } from "@itagan/venue-engine/scene";

const index = createAssemblyIndex(session.snapshot);
const { command, collisions, translation } = index.plan("stage-kit", {
  translation: { x: 1.02, y: 0, z: 0 },
  rotation: 15,
  pivot: { x: 2, z: 3 },    // 可选；默认取首个展开实体，多选建议显式传入中心均值
  grid: 0.1,                // 枢轴网格吸附步长（米）
  tolerance: 0.03,          // 网格吸附后，与附近包围盒边缘/中心的 X/Z 对齐容差（米）
  enforceRoom: true,        // 文档存在 room 时默认开启
  roomMargin: 0.2,          // 房间内边距（米）
  seatRadius: 0.25,         // 启用席位空间索引的椅子半径（米）
  seatClearance: 0.15,      // 额外水平净距（米）
  continuous: true,         // 启用线性平移 + 绕枢轴旋转的连续扫掠检测
  rejectCollisions: false,  // true 时若存在碰撞直接拒绝生成可提交结果
});

if (!collisions.length) {
  session.commit(command);
}
```

### `AssemblyTarget` 支持三种形式

- `string`：单个 `entityId` 或 `groupId`（自动递归展开子组）
- `readonly string[]`：同楼层多选 ID 列表，内部按稳定 ID 去重

### 执行顺序

1. 按 `grid` 对旋转/平移后的枢轴进行网格吸附。
2. 若设置 `tolerance`，沿 X、Z 轴吸附到附近外部实体包围盒的边缘或中心。
3. 使用均匀网格索引预筛同楼层且高度区间重叠的候选对象。
4. 按几何形状精确复判：
   - **凹多边形与旋转矩形**：闭合轮廓相交与包含检测（接触边缘也计为碰撞）。
   - **等直径圆桌**：圆与圆、圆与线段距离及包含检测（非等径圆桌保守按外接矩形处理）。
   - **复合桌面子件**：旋转的桌面子矩形逐件检测，结果附带 `partId` 与 `otherPartId`。
   - **空间要素**：独立的 `obstacle` 与 `corridor` 进入碰撞索引（缺省高度向上延伸），忽略仅用于展示的边界与文本。
   - **房间边界**：支持 `"center"` 与 `"northwest-floor"` 原点、楼层标高、房高和 `roomMargin`。
   - **席位净距**：传入 `seatRadius` 后启用席位空间索引，检查移动组合内的席位与外部物体、障碍及其他席位（刚性组合内部关系保持不变）。

## 三、连续扫掠碰撞（`continuous: true`）

启用 `continuous: true` 时，SDK 对从原始位姿到候选位姿的**线性平移 + 绕枢轴旋转**路径执行区间二分细化：

- 利用中点间距与区间最大位移剔除安全区间。
- 细化深度上限为 **20**，搜索节点上限约 **512**，或位移界限 ≤ `0.00001` 米。
- 达到上限仍无法排除风险时**保守按碰撞处理**（因此贴边操作可能被保守拒绝，碰撞原因标记 `reason: "path"`、`swept: true`）。

## 四、局部避让搜索（`avoid`）

```ts
const avoided = index.avoid(
  ["stage-kit", "screen"],
  { translation: { x: 1, y: 0, z: 0 }, grid: 0.1 },
  0.1, // 搜索步长（米）
  8    // 最大搜索圈数（SDK 硬上限 32 圈）
);
if (avoided) {
  session.commit(avoided.command);
}
```

- 从吸附后的终点出发，按平面距离递增检查有限方格。
- 找到无碰撞终点即返回与 `plan` 同结构的对象；未找到则返回 `undefined`。
- **已知限制**：`avoid` 只验证候选终点，**不生成多段绕障路径**。

## 五、碰撞结果结构（`AssemblyCollision`）

```ts
interface AssemblyCollision {
  entityId: string;
  otherId: string;
  partId?: string;
  otherPartId?: string;
  feature?: boolean;
  reason?: "room" | "seat" | "path";
  seatId?: string;
  otherSeatId?: string;
  swept?: boolean;
}
```

## 底层几何原语（`solid.ts`）

当前工作区已将旋转、轮廓生成、包围盒、点在多边形内、多边形相交、圆与多边形相交逻辑抽离至 `packages/venue-engine/src/solid.ts`（为规划中的 `./space` 独立纯几何入口做准备，见 [模块划分与依赖关系](./modules)）。

## 已知限制

- 不支持任意三维三角网格（Mesh）碰撞检测。
- 不支持不同直径椭圆桌的精确椭圆碰撞（按外接矩形保守检测）。
- 不支持多段自动绕障寻路。
- `createTransformHandles` 中的 `rejectCollisions` 目前仅适用于实体与组合；单席与桌面子件的业务净距仍需宿主校验。

## 交叉引用

- [命令系统、撤销重做及历史记录](./commands)
- [三维 SDK 开发指南](./three)
- [常见问题及故障排查](./troubleshooting)
