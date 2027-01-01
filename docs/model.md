# 数据模型与坐标系

SDK 同时区分**编辑态源图（`Plan`）**、**跨视图只读空间快照（`VenueDocument`）**和**运行期视觉状态（`SeatVisualState` / `SeatOverlay`）**。理解三者之间的边界与坐标约定，是接入二维、三维和智能排座的前提。

## 坐标系约定

`VenueDocument.coordinates` 固定声明如下：

```ts
coordinates: {
  unit: "m",                    // 单位：米（源图未标定时禁止冒充米制约束）
  up: "Y",                      // 垂直向上为 +Y（楼层标高仅叠加一次）
  plane: "XZ",                  // 水平面为 XZ（2D 平面 x 对应 X，y 对应 Z）
  rotation: "clockwise-degrees" // 水平旋转：顺时针角度（度）
}
```

### 2D 与 3D 旋转角换算

Three.js 使用右手坐标系，绕 +Y 轴的偏航角（`yawRad`）以逆时针为正。SDK 在 `@itagan/venue-engine/geometry` 中提供换算函数：

```ts
import { clockwiseDegToYawRad, yawRadToClockwiseDeg } from "@itagan/venue-engine/geometry";

const yawRad = clockwiseDegToYawRad(90); // -Math.PI / 2
const deg = yawRadToClockwiseDeg(yawRad); // 90（保留 0.1° 交互精度）
```

> 切勿在业务代码中手动写 `rotation * Math.PI / 180` 而不取反，否则旋转 90° 的看台与复合桌会在三维视图中镜像错位。

## 三层数据模型

### 1. 编辑源：`Plan`（参数化场馆设计）

`Plan` 保留排块参数（行数、列数、曲率、扇角、椭圆参数）、过道字符串、隐藏槽位、票档与覆盖项（`overrides`）。

```ts
interface Plan {
  id: string;
  name: string;
  version: 1;
  metersPerUnit: number;
  areas: { id: string; name: string; elevation: number; blocks: Block[] }[];
  bands: { id: string; name: string; color: string }[];
}
```

- 通过 `readPlan(input)` 或 `toVenueDocument(plan)` **单向投影**为 `VenueDocument`。
- 不能从扁平化的 `VenueDocument` 反向还原 `Plan` 参数。

### 2. 空间快照：`VenueDocument`（跨端共享契约）

```ts
interface VenueDocument {
  schemaVersion: 1 | 2;
  id: string;
  name: string;
  coordinates: {
    unit: "m";
    up: "Y";
    plane: "XZ";
    rotation: "clockwise-degrees";
  };
  presentation?: {
    metersPerUnit: number;
    palette: { id: string; color: string }[];
  };
  room?: VenueRoomBounds;          // 可选房间边界（支持 center / northwest-floor）
  features?: VenueSpatialFeature[]; // 边界、区域、障碍、通道、出入口
  groups?: VenueGroup[];           // 同楼层组合森林（引用 entityId 或子组 id）
  layers?: VenueLayer[];           // 实体的图层顺序、显隐、锁定
  underlays?: VenueUnderlay[];     // 经米制标定的底图
  floors: { id: string; name: string; elevation: number }[];
  entities: VenueEntity[];
  seats: VenueSeat[];
}
```

以上为字段节选。[当前声明](./reference/root)接受 v1 和 v2。`toVenueDocument(plan)` 输出 v1。需要统一为 v2 时，从 `@itagan/venue-engine/scene` 调用 `migrateVenueDocument(doc)`，它会先校验、再克隆并更新格式版本。原文档保持不变，迁移不会补出缺失的排块参数。

空间文档同时容纳对实际空间的表达和持久化的虚拟区域、标注等实体；非持久化的动态业务状态、临时水印与高亮可使用运行期覆盖或[二维自绘图层](./guide/label-design)。详见[定位与能力](./guide/overview)。

关键实体说明：

- **`VenueEntity`**：内置 `kind` 为 `"object" | "rows" | "table" | "standing" | "stage" | "text" | "boundary"`。
  - `extension?: { type: string; version: number; fields: Record<string, string | number | boolean> }`：自定义实体使用 `x-` 前缀并携带扩展元数据，如 `x-pillar`。
  - `appearance.parts`：复合桌子的局部子矩形，中心为母桌局部米制坐标，可附带稳定 `id` 与 `height`。
  - `outline?: Position3[]`：可选世界坐标轮廓，内孔由 `holes?: Position3[][]` 描述，使用内孔时需要外轮廓。
- **`VenueSeat`**：每个席位必须携带全局唯一的 `id`、归属 `entityId`、楼层 `floorId`、世界坐标 `position`、顺时针角度 `rotation`、排号 `rowLabel`、座号 `seatLabel` 以及 `accessible` / `companion` / `aisleBefore` 标记。可选 `disabled` 表示物理禁用，`tags` 保留宿主标签。
- **`VenueSpatialFeature`**：`role` 取值为 `"boundary" | "zone" | "obstacle" | "corridor" | "entrance" | "exit"`。其中 `obstacle` 与 `corridor` 会参与碰撞索引。
- **`VenueRoomBounds`**：`origin` 支持 `"center"`（默认以原点为中心）与 `"northwest-floor"`（以西北角地面为原点）。

### 3. 运行期视图状态：`SeatVisualState` 与 `SeatOverlay`

```ts
interface SeatVisualState {
  colorKey?: string; // 对应 palette 中的 id 或直接色值
  color?: string;    // 直接覆盖颜色，优先于 colorKey
  alpha?: number;    // 透明度 0..1
  flags?: number;    // 业务自定义位标记（如已售/禁用/无障碍）
}

interface SeatOverlay {
  label?: string;      // 放大后显示的短文本（如姓名/票价）
  labelColor?: string; // 默认 #17314d
  ringColor?: string;  // 外圈高亮描边颜色
  badgeColor?: string; // 右上角角标圆点颜色
}
```

- **二维内置绘制顺序**为 `color` → 可解析的 `colorKey` → 已配置的物理禁用色 → 静态 `styleId`。自定义绘制由宿主处理。
- 在 `patchSeatStates` / `patchSeatOverlays` 中传 `[id, null]` 可清除该席位补丁并恢复默认样式。

## 稳定身份（ID）规则

1. **ID 仅在单文档内唯一**，跨场次/跨文档缓存必须拼接 `documentId` 或 `scope`。
2. **显示文案不参与身份**：座号、排号、实体名称、Three.js `instanceId` 均可能因改排或重绘变化；所有选择、锁座、分配与查座必须锚定稳定 `seatId` / `entityId` / `partId`。
3. **拆合排保留旧 ID**：`splitRows` / `mergeGrids` / `mergeCurved` 通过 `seatIds` 映射保留已有座位 ID；删除已被售出或分配的席位前，必须调用 `diffVenueDocuments(before, after, { protectedSeatIds })` 检查 `diff.conflicts`。
4. **站区容量契约**：自建 `standing` 实体必须显式提供正整数 `capacity`；`summarizeVenueEntities` 对缺失容量的文档不再静默假定为 100。

## 格式版本与运行时修订

| 版本标识 | 位置 | 作用 |
|---|---|---|
| SDK 包版本 | `package.json#version` | 代码分发版本 |
| `Plan.version` | `Plan` 对象 | 演出编辑源格式版本（当前为 `1`） |
| `VenueDocument.schemaVersion` | `VenueDocument` 对象 | 可读 `1` 和 `2`，显式迁移目标为 `2` |
| 快照格式版本 | `serializeScene()` 输出的 `version` | 持久化信封格式（`"venue-scene"` v`1`） |
| 插件工具版本 | `ObjectTool.version` | 自定义对象字段结构版本（正整数） |
| 几何修订 | `geometryRevision` | 场景会话成功应用修改时递增 |
| 视觉流 | `scope` 与 `revision` | 同一作用域内同步视觉批次，详见[数据流与修订](./guide/data-flow) |

## 相关文档

- [SDK 整体架构设计](/guide/architecture)
- [持久化、版本迁移及并发修订指南](/guide/persistence)
- [宿主业务数据示例](/guide/host-model)
- [核心概念与架构边界](/guide/concepts)
