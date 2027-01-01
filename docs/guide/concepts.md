# 核心概念与架构边界

## 物理空间、虚拟元素与图层

实际房间、楼层、舞台、桌椅、通道、障碍等构成场馆的空间事实。逻辑区域、标注、路线和临时业务高亮等虚拟元素可以叠加表达业务含义。是否需要持久化、编辑、参与几何约束或仅用于呈现，决定它应该进入 `VenueDocument`、实体图层还是二维世界层、屏幕层与运行期覆盖层。

统一的空间文档为二维与三维视图提供同一份几何与身份数据；自绘图层是二维渲染扩展，不等同于三维自定义模型能力。详见[定位与能力](./overview)、[布局数据](../model)与[图层与文字自绘](./label-design)。

## 宿主与引擎分工

- **引擎负责**：空间模型（`Plan` / `VenueDocument`）、几何与空间索引、排座/看台布局算法、手势与制图交互状态机、PixiJS 二维编辑、场景会话、约束排座和独立三维适配器。详见[架构与业务边界](./architecture)。
- **宿主负责**：票价、库存、锁座、订单、参会人名单、权限鉴权、撤销/历史裁决（使用 `./objects` 时）、网络请求以及 UI 框架（Vue / React / Element Plus / Vant）。

## 统一坐标系与 2D/3D 换算

`VenueDocument` 使用统一的米制世界坐标：

- **平面**：`XZ` 为水平面，`Y` 轴向上
- **单位**：米（`metersPerUnit` 用于图纸转换）
- **旋转**：平面顺时针角度（度）

面向 Three.js 等右手系 Y 轴向上（偏航角为弧度）的 3D 宿主，统一使用 `@itagan/venue-engine/geometry` 提供的换算函数：

```ts
import {
  clockwiseDegToYawRad,
  yawRadToClockwiseDeg,
} from "@itagan/venue-engine/geometry";

const yaw = clockwiseDegToYawRad(90); // -Math.PI / 2
const deg = yawRadToClockwiseDeg(yaw); // 90
```

## 静态样式与动态状态分离

- `disabled` 是物理属性。库存、权限和订单由宿主独立校验。[查看写入路径](./data-flow)

- `styleId` 只表达静态分类（如价位区、桌型/席位类型）。
- 运行期的动态状态（已售、锁定、已分配、停用等）通过 `viewer.patchSeatStates` 或 `createSeatStateStore` 增量更新，不改写 `VenueDocument`。
- 临时文字标签、外圈高亮和角标圆点使用 `viewer.setSeatOverlays` / `patchSeatOverlays` 叠加，清空后停止绘制对应标记。

## 双编辑入口选型

| 场景 | 推荐入口 | 特点 |
| --- | --- | --- |
| 新业务、服务端持久化、多端协作、自管历史栈 | `@itagan/venue-engine/objects` | 无状态受控适配器，仅发出 `ObjectIntent` 与 `DraftEvent` |
| 本地离线编辑、快速原型、单机设计器 | `@itagan/venue-engine/editor` | 有状态编辑器，内置绘制工具与撤销/重做栈 |

## 身份稳定性原则

- 排块内部使用零基网格键 `r-c`；业务层**只能存储不透明座位 ID**（`seatId`）。
- 禁止从座位 ID 反推排块或行列号。
- 拆分、合并会逐行迁移显式映射 `seatIds`；复制排块/楼层会自动分配新的 `seatNamespace`。

完整契约见 [SDK 设计与契约](/sdk) 与 [数据模型说明](/model)。
