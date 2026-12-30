# 二维图层与文字自绘

**0.47.0-rc.2 本地候选 · REQ-013 / REQ-015**。通用绘制接口按坐标系和插入位置选择。仅需调整现有文字时，可复用 SDK 的定位、显隐和缓存。

## 选择绘制层

| 需求 | 使用方式 | 生命周期 |
| --- | --- | --- |
| 随场馆平移缩放的背景、图案或水印 | Viewer 的 `registerLayer`，背景放在 `underlay` 前，座椅上方可以放在 `overlays` 前 | SDK 管理容器和视口变动，应用复用子节点，内容改变时调用 `invalidate()`，结束时调用 `dispose()` |
| 固定在窗口的水印 | 原始 `createPixiViewer` 的 `screenOverlay` 使用 CSS 像素。profiles 已占用该插槽，`createSceneViewer` 和编辑器可以在宿主容器叠加独立 Canvas、SVG 或 DOM | 应用自行处理尺寸、DPR 和释放，装饰层设 `pointer-events: none`。外部叠层不会自动进入 SDK 画布导出 |
| 改画座椅或实体 | Viewer 的 `renderHooks`，见[自定义绘制](./viewer) | 座椅同时提供矢量和 Canvas 钩子可保留行纹理加速 |
| 接管已有标识 | 下文的 `external` 和 `projectTextLabels()` | Viewer 和编辑器共用同一套布局规则，应用负责文字节点 |

例如，应用可以提供一个已创建的 Pixi 图案节点，挂在场馆底图下方。换成文字、图片或复用的平铺纹理时，接口保持不变。外部纹理由应用释放。

```ts
import type { Container } from "pixi.js"
import type { createSceneViewer } from "@itagan/venue-engine/profiles"

function mountBackground(view: ReturnType<typeof createSceneViewer>, pattern: Container) {
  const bg = view.registerLayer("host-pattern", {
    before: "underlay",
    draw(layer, frame) {
      if (pattern.parent !== layer) layer.addChild(pattern)
      const point = frame.toDraw(0, 0)
      pattern.position.set(point.x, point.y)
    },
  })
  return bg
}
```

世界层不会固定在屏幕上。`registerLayer` 目前只在 Viewer 提供。若后续需统一编辑器与 Viewer 的屏幕层，应复用图层排序、失效和释放机制，水印内容、身份信息和展示策略留给应用。

## 设计决定

由 SDK 算一次文字位置，内置绘制和宿主投影共用结果。默认自动处理清晰度。应用可以只改一种文字的样式、只替换内容，或只接管这一类文字的绘制。即使接管座号，座椅、选中勾、轮椅、禁用斜线、备注和拾取仍由原有路径处理。

| 图中对象 | 角色 | 默认来源和锚点 | RC.1 的实际限制 |
| --- | --- | --- | --- |
| K | `autoRow` | 每排首席向外偏移，考虑镜像、扇形和拼接 | 短文字矢量路径 4 倍采样。行纹理升采样依赖是否有排号 |
| 单座上方排号 | `rowLabel` | 显式排号，座位局部上方 | 颜色和偏移固定，关闭自动排号仍可见 |
| 左区 | `section` | 座区标题，排块局部底边下方 | 13 绘制单位，普通采样 2 倍，满足紧凑标题条件时 3 倍。实体中心与此锚点不同 |
| 1、2、A8 | `seatNumber` | 普通席中心 | 纯数字共享字形，短混合文案 4 倍采样。显隐受细节层和选择状态影响 |
| 伴 | `companion` | 陪同席中心，沿用 `labels.companion` | 矢量路径未指定文字角色，仍为 2 倍。仅有陪同席不会触发行纹理额外升采样 |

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
- **兼容**。保留 `projectLabels()` 的实体中心和覆盖层语义。新方法只返回实际文字锚点。自定义 `drawSeat` 或 `drawSeatCanvas` 返回 true 时延续座椅主体接管约定，对应中心文字也跳过，排号和区名独立。单纯格式化文字无需注册这两个钩子。

## 实现分层和成本控制

1. 在 `venue-renderer` 提取无 Pixi、无 DOM 的角色布局函数。输入为当前 DrawShape、原始席位、主题和可见性，输出局部中心、宽度、角度、文字和样式。默认路径复用样式，以遍历回调消费结果，仅外部请求才构造投影数组。Viewer、profiles 与 createScene 共用规则，VenueEditor 透传。纯数据包和排座求解器不引入渲染依赖。
2. `chunks.ts` 在分块前确定原始排首及区名归属。按原始排身份去重，优先使用实体内 rowIndex，缺失时延续现有 autoRow 分组。禁止按格式化结果分组。区名使用完整区块的 cy 和高度。调整分块可见边界以覆盖向外偏移、旋转后的字框，防止首席离屏时仍可见的 K 被裁掉。
3. `render.ts`、`paintSeatNumbers` 与 `row-raster.ts` 共用解析结果。矢量、行纹理和分离数字层同一帧只能有一个绘制者。只有需要的文字退出烘焙，座椅底图可继续缓存。外部或隐藏文字不得占用内置文字纹理。按文字修订和角色样式版本失效，切换模式清理旧纹理及旧投影，避免重影。
4. **清晰度**。纯数字保留共享字形。短非数字文字包括“伴”和“左区”统一按最终显示尺寸和实际画布分辨率选择 2、3、4 倍采样，保留 RC.1 已有短排号的 4 倍质量。连续缩放复用旧纹理，停稳后按已有每帧预算细化。行纹理按实际可见角色判断需求，不依赖存在自动排号。受 `rasterMaxScale`、尺寸与 `rowBytes` 限制时先保留原密度，仍超限则沿用矢量回退。行纹理统计不含独立文字纹理，不能当作总显存。暂不引入字体文件、SDF 引擎或新 peer。
5. **大场馆**。按可见分块与脏 ID 更新，格式化结果在分块存活期间复用，缓存淘汰后会重算。更新排首席位可能同时触发排号和座号格式化。平移只变换已有锚点。无自定义、无订阅时不维护第二份全场文字表。若自定义内容使纯数字变为混合文字，按最终文本选绘制路径。长文本沿用宽度约束，复杂多行交给外部。

## SDK 验证与边界

1. `tests/viewer-customize-e2e.mjs` 检查短标签采样、预算回退和关闭自动排号的陪同座。采样倍数只说明绘制密度，最终清晰度还取决于画布分辨率、字体和设备。
2. `tests/text-labels.mjs` 用相同场景验证分块与矢量投影、镜像、旋转、同名排、切层、选择、主题和编辑撤销。投影裁剪按最大宽度估计，边缘可能包含少量实际字形已出屏的记录。
3. 构建后运行 `node tests/text-performance.mjs` 检查 2 千、5 万、10 万席。设置 `VENUE_DIST` 指向基线 dist 可采集默认路径。计时覆盖创建至挂载后的首个动画帧，平移 P95 使用 SDK CPU 计时，不含应用自绘或 GPU 完成时间。

候选包验证仅覆盖 SDK。双应用接入、手机和微信 WebView 的视觉与性能验收需单独安排。
