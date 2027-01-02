# 三维 SDK 开发指南

三维能力通过独立包 `@itagan/venue-three` 提供，依赖同版本 `@itagan/venue-engine` 和 `three ^0.186.1`。使用 `mountThreeVenue` 时由挂载器管理相机、光照、控件和渲染循环。使用底层场景对象时由宿主自行管理。两种模式的降级界面均由宿主提供。

## 四个核心 API

| API | 用途 |
|---|---|
| `mountThreeVenue(container, doc, options?)` | 开箱即用 3D 挂载：内置相机、灯光、OrbitControls、ResizeObserver、房壳与 `overlayGroup` |
| `createThreeVenue(doc, options?)` | 只读实例化场景适配，支持自定义资产、拾取、可见标签投影、颜色补丁 |
| `createThreeEditor(snapshot, options?)` | 在只读场景上叠加 `SceneSession`，支持 `preview`、`commit`、`undo`、`redo`、`beginDrag` |
| `createTransformHandles(editor, options?)` | 交互式 3D 变换手柄：X/Y/Z 平移、水平旋转、步进吸附、多选、单席/子件模式与碰撞拒绝 |

### 业务覆盖层挂载点（`mount.overlayGroup`）

使用 `mountThreeVenue` 时，动态大屏（`CanvasTexture`）、业务引导箭头或自定义 3D 标记推荐挂载到 `mount.overlayGroup`，无需直接操作内部 `mount.scene`：

- `mount.update(doc)` 切换文档时会自动保留 `overlayGroup` 及其子节点；
- `mount.dispose()` 会将 `overlayGroup` 从场景移除并执行 `overlayGroup.clear()`；
- `mount.focusBounds(bounds, animate?)` 可按世界包围盒 `{ minX, maxX, minZ, maxZ, minY?, maxY? }` 平滑聚焦区域（与二维 `viewer.focusBounds` 对称）；
- 宿主自建的几何体、材质与纹理仍需由宿主主动调用 `dispose()` 释放。

## 只读场景与外部资产（`createThreeVenue`）

```ts
import { createThreeVenue, type ThreeAsset } from "@itagan/venue-three";

const assets = new Map<string, ThreeAsset>([
  ["vip-chair", { geometry: normalizedUnitBox, material: vipMaterial }],
]);

const venue3d = createThreeVenue(doc, {
  chunkSize: 128,
  occlusion: true, // 标签遮挡检测，每次最多投射 limit * 2 条射线
  assets,
  assetKey: (item) => ("seatLabel" in item && item.accessible ? "vip-chair" : undefined),
  label: (seat) => seat.seatLabel,
  validate: extensions.validate,
  style: extensions.style,
});

scene.add(venue3d.group);
venue3d.switchFloor(doc.floors[0].id);

// 拾取与增量变色
const hit = venue3d.pick(raycaster); // { floorId, entityId, seatId?, partId? }
venue3d.patch([[hit.seatId!, { color: "#10b981" }]]);

// 可见屏幕标签候选（宿主负责用 Canvas/DOM 绘制文字）
const visibleLabels = venue3d.labels(camera, width, height, 60);
```

### 外部资产与内存释放约定

- **归一化单位模型**：传入的 `BufferGeometry` 必须以包围盒中心为原点。
- **实体资产匹配优先级（`resolveEntityAssetKey`）**：当未命中显式 `assetKey(entity)` 时，SDK 会按以下顺序自动匹配 `options.assets` 键名：`assetKey(entity)` → `entity.kind`（含 `x-*` 自定义类型）→ `entity.extension?.type` → `entity.appearance?.objectType`；均未命中时降级为内建几何体（异形轮廓挤出 / 圆柱 / 方块）。
- **批量实例化**：SDK 按匹配到的资产键与空间分块使用 `InstancedMesh` 批量渲染（构建时同步计算 `boundingSphere` 与 `boundingBox`）；席位 `instanceId` 仅在当前分块内有效，请始终通过 `pick()` / `identify()` 换算回稳定 `seatId`。
- **释放责任**：`venue3d.dispose()` 只释放 SDK 内建几何与材质；**宿主传入的 `assets` 必须由宿主持有并负责释放**。

## 三维编辑与变换手柄

```ts
import { createThreeEditor, createTransformHandles } from "@itagan/venue-three";

const editor = createThreeEditor(snapshot, {
  locked: (id) => lockedIds.has(id),
  lockedPart: (entityId, partId) => lockedParts.has(`${entityId}:${partId}`),
});

const handles = createTransformHandles(editor, {
  step: 0.1,            // 轴向平移步进（米）
  angleStep: 5,         // 旋转角度步进（度）
  vertical: false,      // 是否显示 Y 轴升降手柄
  batchRotation: true,  // 是否允许多选绕公共枢轴旋转
  pivot: undefined,     // 可选固定枢轴（场馆坐标）
  rejectCollisions: true, // 实体/组合碰撞时拒绝预览提交
});

// 四种选择目标（单次拖动只能选一种）
handles.select("table-1");
handles.select({ entities: ["table-1", "table-2"] });
handles.select({ seats: ["seat-a", "seat-b"] });
handles.select({ parts: [{ entityId: "table-1", partId: "left-wing" }] });
```

### 两种提交模式

1. **SDK 内建历史提交**：`handles.begin(ray)` → `handles.update(ray)` → `handles.commit()`。
2. **宿主接管草稿（推荐用于多端协作）**：在 `handles.update(ray)` 后读取 `handles.command`，然后调用 `handles.cancel()` 清除临时预览，将 `command` 交给宿主草稿会话或服务端唯一提交。

### 释放顺序

```ts
// 务必先释放手柄，再释放编辑器
handles.dispose();
editor.dispose();
```

## 可运行完整示例

<<< ../../examples/docs/three.ts

## 已知限制

- 异形对象按局部轮廓拉伸；不含真实纹理贴图、环境光遮蔽或骨骼动画。
- `rejectCollisions` 当前仅适用于实体和组合；单席净距与桌面子件碰撞由宿主校验。
- 跨远距离拖动不会动态重新分块；尚未完成十万席连续三维编辑压测。
- 桌面子件仅显示水平平移轴，不允许脱离母桌或越界。

## 交叉引用

- [二维三维协同开发指南](./sync-2d-3d)
- [组合、嵌套、吸附与碰撞检测指南](./assembly)
- [逐入口 API 声明：@itagan/venue-three](/reference/three)

## 底图、文字和虚拟标记

只读场景和编辑器使用相同接口。宿主提供已解码的图片，以文档中的 URL 为键。相机、场景或容器大小改变后，用 CSS 像素尺寸重新投影，再由宿主绘制到 Canvas 或 DOM。

```ts
venue3d.setUnderlayImages(new Map([[url, image]]))
venue3d.setMarkers([{ id: "mine", label: "我的座位", anchor: { kind: "seat", id: seatId } }])
const markers = venue3d.projectMarkers(camera, width, height, { limit: 20 })
const captions = venue3d.projectText(camera, width, height)
venue3d.patchMarkers([["mine", null]])
```

底图和二维场景共用米制宽深、中心点和顺时针角度。未指定位置时，中心为 XZ 原点，高度为楼层标高。底图不参与射线拾取。更新图片集合会替换旧纹理，传空 Map 清空。

文字取 `appearance.caption ?? name`，返回颜色、屏幕字号、最大宽度和原始旋转角度，宿主可保持文字朝向相机。标记的点锚可选填世界高度 `y`，默认取楼层标高。缩放门槛按锚点处每展示单位对应的 CSS 像素计算。标记和文字按可见层、楼层和相机视锥过滤，作为屏幕提示，不做实体遮挡检测。宿主可传入第五个参数测量标记文字宽度，并用返回的中心和宽高处理点击。

## 与二维共用命中规则

每次相机、视口、标记或几何变化后重新执行 `projectMarkers`。SDK 先用相机视锥裁剪标记分块，再投影锚点。位姿预览按反向索引更新跟随移动对象的标记，结构变化在下次投影时重建。标记依然以屏幕提示呈现。

宿主负责判断拖动、手势和点击。点击时将视口内的 CSS 像素和同一相机的 Raycaster 传给 `venue3d.activateTarget(x, y, ray)`，以 `venue3d.onPickTarget(fn)` 接收一次选中事件。交互标记优先，命中后跳过射线拾取。仅查询可调用 `pickTarget(x, y, ray)` 或 `pickMarker(x, y)`。原 pick(ray) 仅查几何。实体子件命中保留 partId，座位命中保留 entityId。跨端业务以标记的 anchor 或对象 ID 关联数据。

### 画布输入

创建场景后调用 `const unbind = venue.bindInput(renderer.domElement, camera, { mouseTapSlop: 5 })`，配合 [统一输入](./viewer#统一输入) 的 onInteraction 和 onPickTarget。3D 的拖动阈值直接传给 bindInput。宿主继续管理相机、渲染和标记投影，镜头切换时调用 `venue.resetInput()` 清除旧焦点。方向键导航使用当前投影与可见楼层对象的中心，不逐个做遮挡检测。重新绑定或 dispose 自动解除旧绑定，也可主动调用 unbind。

## 更新与所有权

仅状态、锁定色和选中变化调用 patchSeatStates，编辑器调用 patch。换图、换座或更改几何使用挂载实例的 update，即使数量相同也要按新 ID 建立拾取索引。更换文档后以新 ID 重放有效状态。构建或绑定失败时原场景保留。样式钩子在写入颜色前执行，延迟楼层复用已解析颜色。

三维查看器在创建场景时读取并保存资产映射和描述字段，惰性楼层使用同一份描述。更新资产需要创建新场景或通过挂载实例更换场景。由 SDK 创建的材质、几何体、实例、画布与监听器由 SDK 回收。通过 assets、entityMaterial、entityGeometry 和 overlayGroup 提供的资源由宿主释放，多个实例共享时在最后一个使用者退出后释放。各宿主应单独创建实体注册表，按同一个 x-* 类型键关联 2D 绘制和 3D 资产。

## 透明度和更新成本

`patchSeatStates` 可按席设置 `alpha`。首次淡化会为相关实例批次创建独立的透明度属性和材质，首次绘制可能编译着色器。普通不透明场景无需预热。恢复到全不透明时复用原材质，再次淡化复用已有资源。仅修改透明度时保留原颜色字段，以免完整状态替换清除原颜色。连续更新优先提交同一批次。

`alpha: 0` 的席位不输出颜色或深度，几何拾取仍然有效。业务是否允许选择由宿主判断。透明度按实例绘制，同批次不按席位深度重新排序。评估时分别测量同步调用、首次淡化、连续更新和清除后重启，记录 `getRendererInfo().software`。到 `onRender` 的耗时包含调度，实际 GPU 完成时间需要设备侧测量。

## 挂载后查询标签与切层（0.51.0 开发中）

```ts
const mount = mountThreeVenue(host, doc, {
  lazyFloors: true,
  onRender() {
    drawZoneNames(mount.labels(40, "feature"))
  },
})
mount.switchFloor(doc.floors[0].id)
```

`drawZoneNames` 由宿主实现。每个结果包含 id、text 和相对容器左上角的 CSS 像素 x、y。挂载器使用当前相机与容器尺寸。容器无面积、已销毁或适配器未实现查询时返回空数组。使用文本节点显示名称。不要在 onRender 中无条件请求重绘。

省略类别时先投影座位，再投影参考区，两者共享默认 200 个名额与 48 × 20 CSS 像素避让网格。`"feature"` 只查询参考区，排除 showLabel 为 false 或名称为空的项。`"seat"` 只查询座位。分别查询时由宿主处理两组间的重叠。底层场景和三维编辑器使用 `labels(camera, width, height, limit, kind)`，已有四参数调用不变。业务标记仍用 projectMarkers。

`switchFloor(id)` 成功后安排重绘，省略 ID 显示全部楼层。未知楼层抛出 UNKNOWN_FLOOR 并保留原显示。已销毁或自定义适配器不支持时返回 false。update 成功换图后按创建选项重新选层，懒加载时优先 initialFloor，缺失则取首层。需要延续用户选层时先确认新图包含该 ID 再切换。
