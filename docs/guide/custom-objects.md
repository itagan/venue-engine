# 自定义对象与组件开发指南

当内置的排块（`rows`）、桌台（`table`）、站区（`standing`）、舞台（`stage`）、文本（`text`）和边界（`boundary`）无法覆盖业务物件（如音控台、导播台、灯架、特装展台）时，可以通过**多边形扩展工具（`ObjectTool`）**和**复合组件（`appearance.parts`）**接入。

## 一、自定义多边形对象（`ObjectTool`）

自定义对象支持使用 `VenueEntity.kind = "object"` 或命名空间自定义类型 `x-*`（如 `x-pillar`），也兼容历史借用 `"stage"` 的方式，通过 `extension` 保存类型、版本和扁平字段（字符串、有限数值或布尔值）。

### 注册与绘制完整示例

以下代码摘自仓库可运行示例 `examples/docs/custom.ts`（同时展示了插件注册、多边形绘制、组合成组与碰撞检测）：

<<< ../../examples/docs/custom.ts

### 顶点与几何限制

- 坐标系为世界 XZ 平面（米），支持**凹多边形**。
- 顶点数上限：**512 个顶点**。
- 调用 `finish(id, floorId, y, fields?)` 时会拒绝：
  - 重复顶点
  - 退化多边形（共线或面积为零）
  - 自相交边
- **草稿控制**：`draft.undo()` 回退上一个顶点，`draft.cancel()` 取消草稿。
- **已知限制**：当前**不支持**任意运行时脚本、以及跨 `ObjectTool.version` 的自动字段迁移。

### 版本校验

`extensions.validate(doc)` 会校验每个带有 `extension` 的实体：

- 若工具未注册或 `ext.version !== tool.version`，报告 `"<entityId> 对象类型或版本不匹配"`。
- 若 `tool.describe(fields)` 抛出异常，报告 `"<entityId> 对象字段无效"`。
- 传入 `fields` 时会自动浅拷贝并 `Object.freeze`，避免工具意外篡改原始快照。

## 二、复合桌面组件（`appearance.parts`）

会议长桌、U 型桌、组合主席台等复杂家具可以通过 `appearance.parts` 描述多个子矩形部件：

```ts
const entity: VenueEntity = {
  // ...其余字段
  kind: "table",
  width: 6,
  depth: 2,
  height: 0.75,
  appearance: {
    color: "#8b5a2b",
    tableShape: "custom",
    parts: [
      { id: "left-wing", x: -2, z: 0, width: 2, depth: 1, height: 0.75 },
      { id: "center-desk", x: 0, z: -0.5, width: 2, depth: 1, height: 0.75 },
      { id: "right-wing", x: 2, z: 0, width: 2, depth: 1, height: 0.75 },
    ],
  },
};
```

### 子件规则与编辑边界

- **`id` 稳定性**：只有提供稳定 `id` 的子件才能被单独选中、锁定（`lockedPart`）和通过 `ComponentEdit` 移动或改尺寸；未命名的子件仅跟随母桌整体移动。
- **局部坐标系**：`x`、`z` 为母桌局部米制坐标，原点位于母桌中心。
- **越界限制**：`ComponentEdit` 修改子件位置或宽高时，严禁超出母桌外框范围。
- **二维与三维行为一致**：在 `@itagan/venue-three` 中，子件默认仅显示水平平移轴，不允许垂直脱离桌面或越界；单席调整不会自动重排邻座，净距由宿主按业务规则校验。

## 交叉引用

- [插件系统及扩展开发指南](./scene)
- [命令系统、撤销重做及历史记录](./commands)
- [组合、嵌套、吸附与碰撞检测指南](./assembly)
- [三维 SDK 开发指南](./three)

## 命名空间实体类型 `x-*`

宿主可使用 `kind: "x-pillar"` 这类以 `x-` 开头的小写命名（`[a-z0-9-]`），无需借用 `"stage"`。要求带 `extension` 元数据且宽、深大于 0；渲染、拾取与会话编辑方式与 `"object"` 一致。可用 `isCustomEntityKind(kind)` 判断。不带 `x-` 前缀的未知 kind 仍会被 `validateVenueDocument` 拒绝。

## 带孔多边形（`holes`）

带有 `outline` 的实体可附带可选 `holes?: Position3[][]` 描述内孔洞（如中庭、立柱镂空），每个孔洞环至少 3 个世界米制坐标点：

- 校验：`validateVenueDocument` 检查 `holes` 必须配合 `outline` 使用；会话编辑还会检查孔洞环顶点数、非退化与无重复点。
- 二维：Pixi 渲染使用 `.cut()` 挖洞并描边，缩略图使用 `evenodd` 填充，拾取使用 `insidePolygon` 支持孔洞穿透。
- 三维与空间：Three.js 挤出自动写入 `Shape.holes`；`./space` 与 `./assembly` 在碰撞、内壁净距与视线检测中自动扣除孔洞区域。
