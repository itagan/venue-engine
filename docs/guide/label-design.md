# 二维文字标识设计提案

**评审稿 · 基线 0.47.0-rc.1 · REQ-013**。下文新增的类型、配置与方法尚未发布。现有能力见[接入手册](./api)。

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

以下为拟议用法。只要清晰度改善的宿主无需配置。示例保留 K 随区块旋转，让左区水平显示，座号选择深色，陪同席显示“伴”。

```ts
const options = {
  labels: { companion: "伴" },
  theme: {
    text: {
      autoRow: { fontSize: 11, weight: 600, color: "#475569" },
      section: { fontSize: 14, rotation: "screen" },
      seatNumber: { color: "#0f172a" },
    },
  },
} satisfies ProposedOptions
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
} satisfies ProposedOptions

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

## 最小类型契约

下列类型描述现有选项和实例的**增量**，开发时并入现有类型，不新增 SDK 入口。

```ts
type TextRole = "autoRow" | "rowLabel" | "section" | "seatNumber" | "companion"
type TextStyle = {
  mode?: "builtin" | "external" | "hidden"
  fontSize?: number
  weight?: 400 | 500 | 600 | 700
  color?: string
  rotation?: "auto" | "screen" | "block" | "seat"
  offset?: { x: number; y: number }
}
type TextInput = Readonly<{
  role: TextRole
  entityId: string
  seatId?: string
  defaultText: string
}>
type ProposedOptions = {
  labels?: { companion?: string }
  theme?: { text?: Partial<Record<TextRole, TextStyle>> }
  formatText?: (input: TextInput) => string | undefined | null
}
type ProjectedText = TextInput & Readonly<{
  key: string
  text: string
  x: number
  y: number
  rotationDeg: number
  fontSizePx: number
  maxWidthPx: number
  color: string
  weight: number
  fontFamily: string
}>
interface TextSurface {
  projectTextLabels(options?: {
    roles?: readonly TextRole[]
    limit?: number
  }): { items: readonly ProjectedText[]; truncated: boolean }
  onTextChange(listener: () => void): () => void
  invalidateText(target?: { seatIds?: readonly string[]; entityIds?: readonly string[] }): void
}
```

- **配置与单位**。角色样式逐字段合并，优先于旧主题字段，再回退到默认值。字体继承 `theme.fontFamily`。字号和附加偏移使用区块局部绘制单位，先计算原始锚点再加偏移，偏移随镜像和旋转变换，字形不镜像。字号需为正有限值，偏移需有限，整次更新校验通过后才生效。未指定颜色时保留座号对比色。复用 Viewer 的 `setTheme`、profiles 的 `patchAppearance({ theme })` 和编辑器 `setTheme`，不修改 Plan 或产生撤销记录。
- **旋转与投影**。`auto` 沿用当前翻转规则，`block` 使用区块角，`seat` 使用区块角加座位局部角，区名回退区块角，`screen` 为水平。投影坐标、字号和宽度均为容器内 CSS 像素，角度顺时针。DPR 只参与采样。外部绘制可以覆盖字号，实现固定屏幕尺寸。
- **显隐顺序**。先执行楼层、图层、实体、裁剪、选择、无障碍和既有 LOD 规则，再执行角色模式。旧 `showRowLabels: false` 只关闭自动排号，`seatLabelPolicy: "never"` 只关闭普通座号。要替换文字用 `external`，无需再关闭原角色。`hidden` 不绘制也不投影。`external` 仅投影，`builtin` 仅内置绘制。模式按角色互斥。选中勾替代普通号时外部也不得重画座号。
- **内容与身份**。格式化器同步纯函数，返回 undefined 沿用原文，null 或空串隐藏，异常回退原文并走既有错误通道。输入只读，禁止把宿主数据写回几何。自动排号使用原始首席 ID，座号、陪同席和显式排号使用座位 ID，区名仅用实体 ID。key 为楼层、实体、角色及锚点 ID 的无歧义组合，不依赖文案、可见顺序或分块编号。排首改变允许 key 改变。
- **订阅与失效**。投影只读取当前可见的外部文字，默认最多 120 条，按稳定绘制顺序截断并报告 truncated。未挂载或无可见结果返回空集。相机、楼层、布局、主题、选择、LOD 或内容更新后，同帧合并通知一次，分帧恢复继续通知。按 ID 失效取并集，空数组无操作，无参清理全部文字缓存。销毁取消任务和订阅，不持有宿主节点。
- **兼容**。保留 `projectLabels()` 的实体中心和覆盖层语义。新方法只返回实际文字锚点。自定义 `drawSeat` 或 `drawSeatCanvas` 返回 true 时延续座椅主体接管约定，对应中心文字也跳过，排号和区名独立。单纯格式化文字无需注册这两个钩子。

## 实现分层和成本控制

1. 在 `venue-renderer` 提取无 Pixi、无 DOM 的角色布局函数。输入为当前 DrawShape、原始席位、主题和可见性，输出局部中心、宽度、角度、文字和样式。默认路径复用样式，以遍历回调消费结果，仅外部请求才构造投影数组。Viewer、profiles 与 createScene 共用规则，VenueEditor 透传。纯数据包和排座求解器不引入渲染依赖。
2. `chunks.ts` 在分块前确定原始排首及区名归属。按原始排身份去重，优先使用实体内 rowIndex，缺失时延续现有 autoRow 分组。禁止按格式化结果分组。区名使用完整区块的 cy 和高度。调整分块可见边界以覆盖向外偏移、旋转后的字框，防止首席离屏时仍可见的 K 被裁掉。
3. `render.ts`、`paintSeatNumbers` 与 `row-raster.ts` 共用解析结果。矢量、行纹理和分离数字层同一帧只能有一个绘制者。只有需要的文字退出烘焙，座椅底图可继续缓存。外部或隐藏文字不得占用内置文字纹理。按文字修订和角色样式版本失效，切换模式清理旧纹理及旧投影，避免重影。
4. **清晰度**。纯数字保留共享字形。短非数字文字包括“伴”和“左区”统一按最终显示尺寸和实际画布分辨率选择 2、3、4 倍采样，保留 RC.1 已有短排号的 4 倍质量。连续缩放复用旧纹理，停稳后按已有每帧预算细化。行纹理按实际可见角色判断需求，不依赖存在自动排号。受 `rasterMaxScale`、尺寸与 `rowBytes` 限制时先保留原密度，仍超限则沿用矢量回退。额外文字纹理单独计量峰值，不能把行纹理指标当总显存。暂不引入字体文件、SDF 引擎或新 peer。
5. **大场馆**。按可见分块与脏 ID 更新，格式化结果仅在内容或几何变化时重算。平移只变换已有锚点。无自定义、无订阅时不维护第二份全场文字表。若自定义内容使纯数字变为混合文字，按最终文本选绘制路径。长文本沿用宽度约束，复杂多行交给外部。

## 交付与验收

| 顺序 | 交付范围 | 通过条件 |
| --- | --- | --- |
| 1 | 统一角色、内置采样、显隐与样式 | 用 K、左区、伴、2、A8 对照 RC.1。关闭全部排号，仅留陪同席时也测矢量及行纹理。检查默认旧图、镜像、旋转和主题热切换 |
| 2 | 内容替换、增量失效、外部投影，Viewer 与编辑器同步开放 | 直排、弧排、扇形、跨块、排首离屏、重复排号、切层、缩放、选中和撤销。内外锚点误差目标 ≤1 CSS px，切换无重复或残留，卸载后无回调 |
| 3 | 双宿主与性能验收 | EasyEvents 保留影院排条并自绘区名。Smart Seating 替换单席短文案并保留图标。用 2k、5 万、10 万席比较首绘、恢复帧数、P95、纹理峰值、回调次数与包体，沿用仓库预算 |

清晰度对照使用相同浏览器、字体、画布分辨率和视角，在 compact 与 high-density、DPR 1/2/3、2.5× 和 4× 下分别截取旋转 0°、30° 的文字。对比同尺寸高分辨率参考图的边缘误差，记录采样和缓存回退。另测手机与微信 WebView。以上为拟议验收条件，RC.1 的采样测试不能替代这些结果。
