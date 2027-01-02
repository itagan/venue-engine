# 二维图层与文字自绘

**0.49.0 · REQ-013 / REQ-015 / REQ-016 / REQ-019**。通用绘制接口按坐标系和插入位置选择。仅需调整现有文字时，可复用 SDK 的定位、显隐和缓存。

## 选择绘制层

`createPixiViewer`、`createSceneViewer`、`createScene`、`VenueEditor` 和 `mountObjectEditor` 共用 `registerLayer()`、`setLayerVisible()` 与 `layerOrder()`。可从对应入口导入 `LayerOptions`、`LayerHandle` 和 `RegisterLayer`。图层只影响本地绘制，不改变场馆数据、编辑历史或拾取结果。

| 需求 | 注册参数 | 坐标与刷新 |
| --- | --- | --- |
| 随场馆移动的图案、路线、背景 | `space: "world"`，可省略。用 `before` 选择世界层插入点 | 节点继承相机变换。相机或米制比例变化时重新调用绘制函数 |
| 满屏底纹或固定背景 | `space: "screen", position: "background"` | 位于世界层下方，可能被不透明底图覆盖 |
| 角标、固定水印 | `space: "screen", position: "foreground"`，前景是屏幕层默认位置 | 位于世界层上方，保留系统标记、框选和工具 HUD 的显示顺序。平移和缩放不会单独触发回调 |

### 一个函数接入所有二维画布

下面的十字标记位于场馆坐标 (2 m, 3 m)，线宽保持 2 CSS px。应用提供的文字位于画布右下角。节点只创建一次，字体和文案由应用决定。

```ts
import { Graphics, Text } from "pixi.js"
import type { RegisterLayer } from "@itagan/venue-engine/viewer"

function addArtwork(view: { registerLayer: RegisterLayer }, caption: string) {
  const cross = new Graphics()
  const world = view.registerLayer("guide", {
    before: "venue",
    draw(layer, frame) {
      if (!cross.parent) layer.addChild(cross)
      const point = frame.toDraw(2, 3)
      cross.position.set(point.x, point.y)
      cross.clear().moveTo(-8, 0).lineTo(8, 0).moveTo(0, -8).lineTo(0, 8)
        .stroke({ color: 0x008080, width: frame.worldStrokeWidth(2) })
    },
  })

  const stamp = new Text({ text: caption, style: { fontSize: 14, fill: 0x475569 } })
  stamp.anchor.set(1)
  stamp.alpha = 0.4
  const fixed = view.registerLayer("stamp", {
    space: "screen",
    draw(layer, frame) {
      if (!stamp.parent) layer.addChild(stamp)
      stamp.position.set(frame.width - 16, frame.height - 16)
    },
  })

  return {
    change(value: string) { stamp.text = value; fixed.invalidate() },
    dispose() { fixed.dispose(); world.dispose() },
  }
}
```

### 顺序与生命周期

- 世界层的插入点依次为 `underlay`、`grid`、`room`、`features`、`venue`、`routes`、`custom`、`overlays`。默认插在 `overlays` 前。编辑器保留未使用的插入点。同一位置按注册顺序叠放，`layerOrder()` 返回从底到顶的逻辑顺序，系统 UI 不在列表内。旧版 Viewer 的 `screenOverlay` 仍可使用。
- ID 在两个空间内共用，须非空且不能与内置插入点重名。屏幕层使用 `position`，世界层使用 `before`，混用会抛出 `INVALID_ARGUMENT`。图层可在拿到实例后注册，包括挂载前。对象编辑器在异步挂载完成后返回实例。
- `ScreenLayerFrame` 提供 `floorId`、`width`、`height`，原点为画布左上角，单位为 CSS px，无需乘 DPR。`WorldLayerFrame` 还提供相机原点、缩放、`metersPerUnit` 以及示例中的换算方法。两个空间都会在初次绘制、尺寸变化、换层、恢复上下文、重新显示或主动失效时刷新。
- `draw` 可省略。可直接操作返回句柄的 `container`，更新后调用 `invalidate()`。同一帧的多次刷新请求会合并。隐藏时暂停回调，重新显示时绘制最新内容。绘制异常通过 Viewer 的 `onRenderError` 或编辑器的 `onError` 上报。避免在绘制函数里无条件请求下一帧。
- `setLayerVisible(id, false)` 暂时隐藏图层。`dispose()` 移除图层并销毁其子节点，重复调用安全。画布销毁时一并释放剩余图层。外部纹理、网络加载与应用监听器由宿主管理。自绘内容的纹理不计入 SDK 行纹理预算。
- 需要改画座椅主体时见 [Viewer 绘制钩子](./viewer)。仅需接管已有文字时，下面的布局与投影可复用 SDK 的细节层规则。

## 文字布局

由 SDK 算一次文字位置，内置绘制和宿主投影共用结果。默认自动处理清晰度。应用可以只改一种文字的样式、只替换内容，或只接管这一类文字的绘制。即使接管座号，座椅、选中勾、轮椅、禁用斜线、备注和拾取仍由原有路径处理。

| 图中对象 | 角色 | 默认来源和锚点 | 内置采样策略 |
| --- | --- | --- | --- |
| K | `autoRow` | 每排首席向外偏移，考虑镜像、扇形和拼接 | 独立文字按倍率分档，纯数字复用字形。烘焙入行纹理时受行预算限制 |
| 单座上方排号 | `rowLabel` | 显式排号，座位局部上方 | 纯数字复用字形。关闭自动排号仍可见 |
| 左区 | `section` | 座区标题，排块局部底边下方 | 短标题按实际像素密度选择 3 至 12 倍采样 |
| 1、2、A8 | `seatNumber` | 普通席中心 | 纯数字共享字形，短混合文案 4 倍采样。显隐受细节层和选择状态影响 |
| 伴 | `companion` | 陪同席中心，沿用 `labels.companion` | 短文字按倍率分档，行纹理受预算限制 |

五类文字覆盖截图和新增反馈。舞台、桌名和独立文字可在后续复用布局器。额外第二行、头像或角标继续使用 Viewer 的 `SeatOverlay`。固定在屏幕边缘的排条使用 `projectRowRail()`。三维保留独立相机和遮挡逻辑。

## 一份配置，按需扩展

只要清晰度改善的宿主无需配置。示例保留 K 随区块旋转，让左区水平显示，座号选择深色，陪同席显示“伴”。

```ts
import type { createSceneViewer, SceneViewerOptions, ProjectedText } from "@itagan/venue-engine/profiles"
type TextSurface = Pick<ReturnType<typeof createSceneViewer>,
  "projectTextLabels" | "onTextChange" | "invalidateText">

const options = {
  labels: { companion: "伴" },
  theme: {
    text: {
      autoRow: { fontSize: 11, weight: 600, color: "#475569" },
      section: { fontSize: 14, rotation: "screen" },
      seatNumber: { color: "#0f172a" },
    },
  },
} satisfies SceneViewerOptions
```

下例将少量座号替换为应用提供的短文本。未匹配的座位保持原样。只有区名交给应用画，更新一席无需重新创建查看器。

```ts
const names = new Map([["s-12", "林"]])
const custom = {
  ...options,
  theme: { text: { ...options.theme.text, section: { mode: "external", rotation: "screen" } } },
  formatText(input) {
    if (input.role === "seatNumber" && input.seatId) return names.get(input.seatId)
  },
} satisfies SceneViewerOptions

function connect(view: TextSurface, draw: (items: readonly ProjectedText[]) => void) {
  const refresh = () => draw(view.projectTextLabels({ roles: ["section"], limit: 24 }).items)
  const stop = view.onTextChange(refresh)
  refresh()
  return () => { stop(); draw([]) }
}

function updateName(view: TextSurface) {
  names.set("s-12", "周")
  view.invalidateText({ seatIds: ["s-12"] })
}
```

应用用返回的 key 复用 DOM/SVG 或自管 Canvas 节点。以容器左上角为原点，居中定位后旋转，文本用 `textContent`，默认 `pointer-events: none`。复杂卡片可按 seatId 查询宿主数据。交互式内容沿用 Marker 拾取或由应用处理键盘、焦点和事件。卸载前执行清理函数。

## 配置与行为

`TextRole`、`TextStyle`、`TextInput`、`TextFormatter`、`ProjectedText`、`TextProjectionOptions` 和 `TextInvalidation` 从 [viewer](../reference/viewer)、[profiles](../reference/profiles) 或 [editor](../reference/editor) 引入。样式支持 `fontSize`、`weight`（400、500、600、700）、`color`、`offset`、`mode` 和 `rotation`。返回的字号与最大宽度分别为 `fontSizePx` 和 `maxWidthPx`，外部绘制需自行适配宽度。

- **配置与单位**。角色样式逐字段合并，优先于旧主题字段，再回退到默认值。字体继承 `theme.fontFamily`。字号和附加偏移使用区块局部绘制单位，先计算原始锚点再加偏移，偏移随镜像和旋转变换，字形不镜像。字号需为正有限值，偏移需有限，整次更新校验通过后才生效。未指定颜色时保留座号对比色。复用 Viewer 的 `setTheme`、profiles 的 `patchAppearance({ theme })` 和编辑器 `setTheme`，不修改 Plan 或产生撤销记录。
- **旋转与投影**。`auto` 沿用当前翻转规则，`block` 使用区块角，`seat` 使用区块角加座位局部角，区名回退区块角，`screen` 为水平。投影坐标、字号和宽度均为容器内 CSS 像素，角度顺时针。DPR 只参与采样。外部绘制可以覆盖字号，实现固定屏幕尺寸。
- **显隐顺序**。先执行楼层、图层、实体、裁剪、选择、无障碍和既有 LOD 规则，再执行角色模式。旧 `showRowLabels: false` 只关闭自动排号，`seatLabelPolicy: "never"` 只关闭普通座号。要替换文字用 `external`，无需再关闭原角色。`hidden` 不绘制也不投影。`external` 仅投影，`builtin` 仅内置绘制。模式按角色互斥。选中勾替代普通号时外部也不得重画座号。
- **内容与身份**。格式化器同步纯函数，返回 undefined 沿用原文，null 或空串隐藏，异常回退原文并走既有错误通道。输入只读，禁止把宿主数据写回几何。自动排号使用原始首席 ID，座号、陪同席和显式排号使用座位 ID，区名仅用实体 ID。key 为楼层、实体、角色及锚点 ID 的无歧义组合，不依赖文案、可见顺序或分块编号。排首改变允许 key 改变。
- **订阅与失效**。投影只读取当前可见的外部文字，默认最多 120 条，按当前区块和文字组顺序截断并报告 truncated。未挂载或无可见结果返回空集。相机、楼层、布局、主题、选择、LOD 或内容更新后，每次提交绘制后通知，连续失效合并到下一次绘制，分帧恢复继续通知。按 ID 失效取并集，空数组无操作，无参清理全部文字缓存。销毁取消任务和订阅，不持有宿主节点。
- **共用座椅外观**。编辑器和 Viewer 的 [renderHooks](./viewer#让编辑与查看共用座椅样式) 共用局部坐标契约。compact 的默认字体路径会在数字预热后的另一个过渡帧，最多测量一个短非 ASCII 排号，避免在恢复首帧集中加载回退字体。仅查阅前四个分块、每块前十六席，不缓存宿主文字。
- **兼容**。保留 `projectLabels()` 的实体中心和覆盖层语义。新方法只返回实际文字锚点。自定义 `drawSeat` 或 `drawSeatCanvas` 返回 true 时延续座椅主体接管约定，对应中心文字也跳过，排号和区名独立。单纯格式化文字无需注册这两个钩子。

## 实现分层和成本控制

1. 在 `venue-renderer` 提取无 Pixi、无 DOM 的角色布局函数。输入为当前 DrawShape、原始席位、主题和可见性，输出局部中心、宽度、角度、文字和样式。默认路径复用样式，以遍历回调消费结果，仅外部请求才构造投影数组。Viewer、profiles 与 createScene 共用规则，VenueEditor 透传。纯数据包和排座求解器不引入渲染依赖。
2. `chunks.ts` 在分块前确定原始排首及区名归属。按原始排身份去重，优先使用实体内 rowIndex，缺失时延续现有 autoRow 分组。禁止按格式化结果分组。区名使用完整区块的 cy 和高度。调整分块可见边界以覆盖向外偏移、旋转后的字框，防止首席离屏时仍可见的 K 被裁掉。
3. `render.ts`、`paintSeatNumbers` 与 `row-raster.ts` 共用解析结果。矢量、行纹理和分离数字层同一帧只能有一个绘制者。只有需要的文字退出烘焙，座椅底图可继续缓存。外部或隐藏文字不得占用内置文字纹理。按文字修订和角色样式版本失效，切换模式清理旧纹理及旧投影，避免重影。
4. **清晰度**。内置独立文字使用相机倍率乘以渲染分辨率。短排号、陪同标记从 4 倍起，短区名从 3 倍起，高倍时切换到 6、8、12 倍。区名宽度超过 80 绘图单位最多用 6 倍。短物体标题也在停稳后分档，详见[画布分辨率与标题](./viewer)。超过 160×28 的区名和标题或超过 64×20 的其他文字沿用基础采样。Viewer 运动期间保留已有密度，停稳后直接更新可见文字的分辨率。纯数字排号、纯数字座号及最多 12 个 ASCII 字母、数字或连字符组成的座号共用 BitmapText 路径。其他短座号使用固定 4 倍采样。行纹理仍受 `rasterMaxScale`、尺寸和 `rowBytes` 限制，行缓存统计不含独立文字纹理。未增加字体文件或渲染依赖。
5. **大场馆**。按可见分块与脏 ID 更新，格式化结果在分块存活期间复用，缓存淘汰后会重算。更新排首席位可能同时触发排号和座号格式化。平移只变换已有锚点。无自定义、无订阅时不维护第二份全场文字表。若自定义内容使纯数字变为混合文字，按最终文本选绘制路径。长文本沿用宽度约束，复杂多行交给外部。

## SDK 验证与边界

1. `tests/viewer-customize-e2e.mjs` 检查短标签采样、预算回退和关闭自动排号的陪同座。采样倍数只说明绘制密度，最终清晰度还取决于画布分辨率、字体和设备。
2. `tests/text-labels.mjs` 用相同场景验证分块与矢量投影、镜像、旋转、同名排、切层、选择、主题和编辑撤销。投影裁剪按最大宽度估计，边缘可能包含少量实际字形已出屏的记录。
3. `tests/scene-layers.mjs` 在 DPR 2 下对五种画布检查图层顺序、缩放、窗口尺寸变化、像素位置、异常隔离和释放。
4. 构建后运行 `node tests/text-performance.mjs` 检查 2 千、5 万、10 万席。设置 `VENUE_DIST` 指向基线 dist 可采集默认路径。计时覆盖创建至挂载后的首个动画帧，平移 P95 使用 SDK CPU 计时，不含应用自绘或 GPU 完成时间。

桌面浏览器的验收结果仅适用于对应设备。手机和微信 WebView 需单独验证清晰度与性能。
