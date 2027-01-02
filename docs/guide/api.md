# 完整公共 API 参考手册

::: warning 高速迭代阶段 · API 尚未稳定
项目目前处于 **0.x 高速迭代与持续优化阶段，API 尚未达到稳定版本**。公开入口、接口签名、配置、默认行为和数据契约仍可能演进，包括向后不兼容的调整。建议锁定已验证的精确 SDK 版本，同时对齐使用的 Engine、Seating 和 Three 包；升级前查阅版本记录与迁移说明并在测试环境复验、保留原始场馆数据和锁文件。 请参阅[升级与回退](./migration)。
:::

本手册覆盖 `@itagan/venue-engine`（当前版本 `0.51.0`）与独立包 `@itagan/venue-seating`、`@itagan/venue-three` 的**全部对外入口**与**核心 API 规范**。

[二维图层与文字自绘](./label-design)介绍背景图层、屏幕叠层、文字样式和按席刷新。

每个入口的完整自动同步导出列表与原始 TypeScript `.d.ts` 声明，请点击下表对应链接。

| 入口路径 | 声明页 | 核心职责 |
|---|---|---|
| `@itagan/venue-engine` | [主包根入口](/reference/root) | `Plan` 读取、投影、`syncVenueDocumentFromPlan`、基础校验、`VenueError`、状态差量、无界面查询 |
| `@itagan/venue-engine/core` | [./core](/reference/core) | 无画布编辑核心 `createEditor`、显式事务、冲突校验、工具元数据 |
| `@itagan/venue-engine/geometry` | [./geometry](/reference/geometry) | 空间索引、包围盒、角度换算、小地图投影 |
| `@itagan/venue-engine/layout` | [./layout](/reference/layout) | 排块生成、拆排合排、扇形与看台 |
| `@itagan/venue-engine/interaction` | [./interaction](/reference/interaction) | 手势状态机与制图工具 |
| `@itagan/venue-engine/scene` | [./scene](/reference/scene) | 快照、命令会话、组合碰撞、插件、持久化、状态流 |
| `@itagan/venue-engine/profiles` | [./profiles](/reference/profiles) | `createSceneViewer` 通用规模档位、`createSceneProfiles().define`、声明式实体注册表 `createEntityRegistry` |
| `@itagan/venue-engine/viewer` | [./viewer](/reference/viewer) | 高性能二维只读 PixiJS 查看器 |
| `@itagan/venue-engine/objects` | [./objects](/reference/objects) | 无状态受控二维对象编辑器 |
| `@itagan/venue-engine/editor` | [./editor](/reference/editor) | 自带撤销栈的离线场馆设计器 |
| `@itagan/venue-engine/space` | [./space](/reference/space) | 纯几何实体、碰撞原语、净距与视线遮挡检查 |
| `@itagan/venue-engine/routing` | [./routing](/reference/routing) | 无渲染依赖的多楼层 A* 与走廊加权寻路 |
| `@itagan/venue-seating` | [@itagan/venue-seating](/reference/presets) | 排座求解、连座滑窗、诊断、查座、Worker/远程客户端、布局预设与米制实体工厂 |
| `@itagan/venue-three` | [@itagan/venue-three](/reference/three) | 三维只读查看（支持 `lazyFloors`）、编辑、变换手柄 |

---

## 0.50 开发期契约分级

三包 exports 和上表声明页列出的名称默认按 public 管理。0.x 升级仍要核对迁移说明。下表标出的 experimental 项可随 0.x 次版本调整，请锁定验证版本。其余源码模块、声明文件中未导出的辅助名以及渲染缓存均为 internal，不能深路径导入。分级适用于本开发分支，当前 npm 版本没有新增接口。

| 操作 | 分级 | 类别与所有权 | 生命周期和单位 |
|---|---|---|---|
| querySeats、querySeatIds | public | query，数组归调用者，席位借用输入 | 与输入一致，XZ 米 |
| viewer.getSeat | public | query，冻结席位 | 当前文档快照，XZ 米 |
| session.view、投影 view | public | query，冻结只读视图 | 每次重新读取取得当前版本，旧对象仍可读 |
| projectFloorOverview | experimental | query，独立组件与轮廓 | 单次计算，XZ 米，详见[楼层投影](./scene) |
| editor.selectAll、editor.execute([{ op: "lock", blockId, value }]) | public | command，选择按工具过滤，几何锁写入 Plan | 同步，读取 shape.geometryLocked 判断关联锁 |
| editor.getBlock、editor.isLocked / isBlockLocked、VenueEditor.pickTarget | public | query，返回深冻结 `ReadView<Block>`、锁布尔值或命中摘要 | 同步，不暴露内部可变引用 |
| editor.execute([{ op: "block" \| "rows", ... }]) | public | command，受控校验并写入 Plan | 同步，Plan 绘图单位，支持 `null` 清除可选字段 |
| VenueDocumentView（model / engine / viewer / profiles / three 只读入参） | public | query，兼容深只读与普通 `VenueDocument` | 只读借用，不修改调用方输入 |
| ViewerTheme.seat.selection（`"outline" \| "fill" \| "inset"`） | public | theme，控制默认选中绘制方式 | `fill`/`inset` 保持 `seatSize` 外径并保留 `rowRaster` 快路径 |
| editor.execute、edit、undo、redo | public | command，编辑器拥有源图和历史 | 同步，Plan 绘图单位，角度为度 |
| session.preview、commit | public | query 与 command，按文档和修订检查 | 预览不写历史，提交使用绝对米制位姿 |
| fitFanArc | public，草稿写入 | 只读 base，原地写 next.cols 和 next.gap，不提交历史 | 角度为度，座距为绘图单位，[使用示例](./editing) |
| Three 挂载实例 labels、switchFloor | public | 标签查询返回独立投影，切层修改当前显示 | 挂载期间，CSS 像素，[参数与换图](./three) |
| blockDefaults、boundaryStyle | experimental | 创建配置与 extension，回调只收标量 | 实例级，[单位与刷新](./editing) |
| registerLayer、drawEntity | public | extension，图层容器或绘制上下文可写，实体借用只读 | 回调中使用，注销或销毁后释放 |

## 跨入口选择与迁移

H5 将画布按需加载时，从 `@itagan/venue-engine/scene` 静态导入 createSceneSync。使用动态 import 加载 profiles 下的 createSceneViewer。若将 profiles 同时作为静态入口，打包器可能把渲染依赖带入首屏。

按上表的任务选择入口。排位统一从 layout 导入 `seats`，注册表统一从 profiles 导入 `createEntityRegistry`，编辑器写入从 core 导入 `EditorCommand`。三个包的安装示例见仓库 tests/fixtures/public-contracts.ts。

| 既有写法 | 推荐写法 | 数据语义 |
|---|---|---|
| core 或 interaction 的 bounds | interaction 的 selectionBounds | 选区形状集合 |
| space 的 bounds | space 的 footprintBounds | XZ 平面轮廓 |
| geometry 与 space 同时导入 Point | 分别使用 `/geometry` 的 `PointXY`、`/space` 的 `PointXZ` | 前者使用 x/y，后者使用 x/z，调用方明确坐标转换 |
| core 或 interaction 的 editorCommand | interaction 的 resolveEditorShortcut | 解释键盘输入 |

注册表的变更若被订阅方拒绝，会恢复此前的扩展和顺序。注册表通知期间提交嵌套变更会抛出 `CONFLICT`。

发布前在构建后运行 `node tests/api-contracts.mjs`。它核对跨入口引用、双向类型兼容性、泛型声明与去注释后的声明文件摘要。变更后先核对声明页差异，再通过 `--write` 更新清单。摘要变化需要审查，不能直接据此判断破坏性。

### 选择视图和同步入口

| 任务 | 推荐 API | 返回值与职责 |
|---|---|---|
| 无画布查询、楼层与选择 | 根入口 `createViewer` | 返回无画布的场馆视图模型。支持座位查询与选择，`focusSeat` 返回米制位置。 |
| 通用二维选座 | `/profiles` 的 `createSceneViewer` | 返回可挂载的查看器，支持设备档位、输入、标记和自定义实体。 |
| 自管配置的二维渲染 | `/viewer` 的 `createPixiViewer` | 返回可挂载的二维查看器，由宿主直接提供渲染配置。 |
| 视觉通道写入与目标切换 | `/scene` 的 `createSceneSync` | 返回同步器，用确认快照重放标记、座位状态和覆盖层。 |
| 有序 SSE 或 WebSocket 视觉状态 | `/scene` 的 `createVisualFeed` | 返回带作用域和修订的状态流，报告 `applied`、`stale` 或 `resync`。宿主负责把业务事件转换为完整视觉值。 |

### 多边形内孔

`stage`、`standing` 和 `boundary` 可在 `polygon` 内声明 `holes`。内外环都以区块中心为原点，横纵坐标分别按宽、高归一化。每个环至少提供三个有限坐标点。请提供完全在外环内、互不相交的简单内环。输入校验检查结构和坐标，不修复拓扑。举例来说，宽 200、高 100 的区块中，归一化点 (0.25, -0.25) 对应旋转前的局部偏移 (50, -25)。若 `plan.metersPerUnit = 0.05`，该局部偏移为 (2.5, -1.25) 米。`VenueDocument` 的 `outline` 和 `holes` 还会应用区块变换，记录世界坐标。带孔站区在放置标题时会检查整条文字带，空间不足时缩小字号。按可用宽度适配后的字号若低于 8 个绘图单位，则隐藏标题。该下限只用于带孔站区，不随相机倍率变化。

```ts
const ring = (r: number) => [
  { x: -r, y: -r }, { x: r, y: -r },
  { x: r, y: r }, { x: -r, y: r },
]
const shape = { polygon: ring(0.5), holes: [ring(0.15)] }
```

将 `shape` 合入区块后，`toVenueDocument` 会应用镜像、旋转和米制换算。`fillBoundary` 为内外边缘保留同样的间距。修改已关联的边界后，使用 `synchronizeFills` 重算。`findStandingOverlaps` 忽略完整落入孔中的座位，接触孔边仍计入重叠。

### 放大排号与座号

短自动排号、单座排号和未命中字形图集的短座号使用 4 倍采样。纯数字及最多 12 个 ASCII 字母、数字或连字符组成的座号复用图集。长文本保留原采样，纯数字继续使用共享字形图集。紧凑模式下带排号的行纹理在目标密度为 3 倍时尝试升至 4 倍，受 `lod.rasterMaxScale`、单纹理尺寸和 `cacheBudget.rowBytes` 限制。画布分辨率与排号显隐配置保持不变。

### 三维席位颜色与透明度

`createThreeVenue` 和 `mountThreeVenue` 接受 `theme: { seat: { disabled: { color: "#aab4be" } } }`。显式状态色和可解析的颜色键优先，清空状态后恢复禁用色。省略主题沿用原配色。

`venue.patch([["seat-1", { alpha: 0.35 }]])` 可弱化非目标席。挂载实例使用 `patchSeatStates`。透明度限制在 0 到 1，省略或非有限值按 1 处理。透明席仍可拾取。内置座椅与常规 Three 网格材质按实例混合，首次弱化时为对应批次复制几何并分配透明度属性。批内透明实例不逐席排序，重叠视角可能出现遮挡差异。自定义 ShaderMaterial 由宿主控制。

### 单席物理禁用和标签

SDK 支持在 `Plan` 的区块单席 `Override` 中写入 `disabled?: boolean` 和 `tags?: readonly string[]`。文档投影将它们传递给 `VenueSeat`，直接使用 `viewer.getSeat(id)` 或绘制钩子即可读取。标签区分大小写，保留输入顺序，要求非空白且不重复。可写 `disabled: false` 和 `tags: []` 清除对应设置。旧图省略字段时沿用原有行为。

```ts
const previous = editor.exportPlan().areas[0].blocks[0].overrides["0-2"];
editor.execute([{
  op: "overrides",
  blockId,
  changes: { "0-2": { ...previous, disabled: true, tags: ["maintenance"] } },
}]);
```

`overrides` 命令会替换指定槽位的覆盖记录，需要保留其他字段时从原记录展开。禁用席保留 ID、位置、编号和几何，也可在编辑器中选中检查。查看器按原规则命中，宿主可按场景配置视觉提示及用户选座校验。应用负责解释标签、决定跨场次继承策略，以及验证售卖与预留操作。

### 禁用座位外观

编辑器与 Viewer 共享 `theme.seat.disabled`。以下配置可用于创建实例，也可用 `VenueEditor.setTheme`、`createScene` 返回的 `setTheme` 或 Viewer 的主题接口动态更新。

```ts
const theme = {
  seat: {
    disabled: { color: "#aab4be", strike: true, showNote: false },
  },
};
```

- 省略配置时沿用现有着色与备注点，无斜线。详情层支持斜线，远景仅应用禁用色。
- Viewer 依次采用视觉状态的 `color`、可解析的 `colorKey`（调色板键或十六进制色值）、物理禁用色、基础样式色。动态键即使与 `styleId` 相同也生效。清除视觉状态后恢复禁用色。仅变更透明度或标记不会覆盖禁用色。宿主自定义绘制继续拥有自己的席位绘制逻辑。
- `showNote: false` 仅隐藏禁用席的内置备注圆点。修改主题不改变场馆数据、编辑历史、选中或命中。

### `createSceneSync` 的写入和恢复

先读[同步路径选择](./data-flow)，或[运行断档补拉示例](./state-machines#feed)。

| 操作 | 输入、返回与异常 |
|---|---|
| `update(snapshot)` | 处理传入通道的全量数据。空 Map 清空该通道，缺省通道保持原状。 |
| `patch(delta)` | 差量条目整体替换，`null` 删除。同一 ID 最后一项生效。 |
| `snapshot({ requireConfirmed })` | 返回已确认各通道的独立 Map。默认允许调试时读取已确认部分。传入 `true` 后，未恢复的几何或视觉写入会抛出 `CONFLICT`。 |
| `fork(nextTarget)` | 从已确认状态回放到同一几何的新空目标，返回独立同步器。任一通道失败会抛错。 |
| `clear()` | 清除目标中受同步器管理的数据。若此前全量座位状态替换失败，会重试整个座位状态通道的清空。 |
| `reset()` | 清除同步器的确认基线和失败记录。只在宿主已重建或清理目标时使用。 |

`update` 与 `patch` 返回布尔值，表示是否交付已知变更或执行恢复。初始空 Map 可能调用目标的全量设置方法，即使返回 `false`，所以这个返回值不能用于判断目标是否执行过回调。写入顺序为标记、座位状态、覆盖层。后续通道失败时，前面已经确认的通道保留。

应用已收到变更 ID 时，可直接调用 `sceneSync.patch({ seatStates: changes })`，或将完整视觉状态补丁传给 `viewer.patchSeatStates(changes)`。只有颜色键全量快照时，可使用 `diffSeatStates`，只为颜色变化的 ID 构造补丁。

```ts
// previousColors / nextColors 为两个 ReadonlyMap<string, string>。
const changes = diffSeatStates(previousColors, nextColors, {
  getState: confirmedSeatStates.get,
});
viewer.patchSeatStates(changes);
```

`getState` 从宿主已确认的完整状态中按 ID 读取，可使用 `createSeatStateStore()` 的 `get`。同步目标成功应用后再更新宿主状态和颜色基线。删除颜色键会清除 `colorKey`，保留 `color`、`alpha` 和 `flags`，没有其他字段时生成 `null` 删除补丁。直接指定的 `color` 仍优先于调色板键，覆盖层仍走独立通道。无变更不会生成补丁或调用 `getState`。不同全量快照仍需遍历比较，输入相同快照引用时直接返回空结果。

已知 ID 的差量失败可以用新差量或全量修复。仅实现 `patchSeatStates` 的目标通过差量接收初始快照，失败后也按已知 ID 修复。只有目标实现了 `setSeatStates` 且全量替换抛错后，该通道要求 `update` 重送权威全量或使用 `clear`，此时继续 `patch` 会抛出 `CONFLICT`。

几何替换方法抛错后，目标可能已经改变。此时视觉写入、清空和严格快照会抛出 `CONFLICT`。重送权威几何和完整的视觉通道可恢复，即使重送的是原先确认过的同一修订。宿主若已独立将目标还原到空白状态，也可用 `reset()` 开始新基线。

### 同一场次的二维三维回放

可运行示例见仓库 `examples/docs/visual-session.ts`，测试命令为 `node scripts/run-tests.mjs visual-session`。每次打开场次或替换几何时创建独立会话，让旧请求继续引用旧会话并在切换时调用 `close()`。示例在同步投递结束后按最新恢复下限补拉，同一时间只有一个在途请求。重试三次仍失败时由宿主处理异常并显式调用 `recover()`。网络退避、认证、销毁旧订阅由宿主负责。

| 目标能力 | 写入与恢复 |
| --- | --- |
| 仅有 `patchSeatStates` | 初始目标须为空。已知 ID 写入失败可用下一批差量修复 |
| 同时有 `setSeatStates` | 首次替换失败可能影响未知 ID。重送全量或成功清空后再写差量 |
| 无 `patchSeatOverlays` | 顶层 `update` 与 `patch` 仍接收覆盖层，`snapshot()` 可以带回二维目标。子通道不可直接调用 |
| 同场次同几何切换 | 等新挂载完成后调用 `sync.fork(nextTarget)`，返回成功后再切换引用和释放旧目标。失败时由宿主销毁候选目标。 |

使用独立挂载容器，确保新挂载不会提前移除旧画布。调用 `fork` 前由宿主确认新目标为空、且已挂载同一几何。SDK 在同步回放期间保护源基线，成功后两个同步器可各自写入。候选目标若部分写入后抛错，应释放或清理后再试。同步器仅迁移标记、座位视觉状态和覆盖层。选择、相机、分配及几何数据由宿主管理。示例函数不属于 npm 导出。

### 高频颜色和覆盖层更新

仓库 `examples/docs/visual-delta.ts` 展示了如何在宿主已知变更 ID 时批量刷新。对已确认的业务状态调用 `mark(id)`，在下一次渲染前调用 `flush()`。同席只读取最终值。解析函数返回完整状态或删除标记 `null`，颜色更新时保留需要的透明度和状态位。备注与动态标签的优先级由宿主决定。仅有完整快照时调用 `flush({seatStates,seatOverlays})`，两个空表表示清空。

该适配器只合并视觉刷新。请先处理修订与断档，切换场次时销毁旧队列及预约的帧回调。不要用它延迟确认库存交易或合并业务命令。失败后重新提交，完整替换失败后须重送完整快照。示例不增加 npm 导出。

## 核心 API 详细规范

### 1. `createPixiViewer`

- **功能描述**：创建高性能二维只读 PixiJS 选座查看器，支持总览/详情 LOD 分块缓存、WebGL 2 分片上传、触控手势与上下文丢失恢复。
- **导入路径**：`@itagan/venue-engine/viewer`
- **TypeScript 类型声明**：
  ```ts
  declare function createPixiViewer(
    data: VenueDocument,
    options?: {
      chunkSize?: number;
      renderProfile?: "auto" | "quality" | "compact";
      maxResolution?: number;
      textureWarningBytes?: number;
      onTexturePressure?: (bytes: number) => void;
      onPaint?: (entityId: string, seatCount: number) => void;
      label?: (seat: ReadView<VenueSeat>) => string | undefined;
      validate?: (doc: VenueDocumentView) => readonly string[];
      style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
    }
  ): PixiViewerInstance;
  ```
- **参数及默认值**：`chunkSize` 默认使用内置上限（大看台常用 `128`）；`renderProfile` 默认 `"auto"`（≥10,000 席且触控或内存 ≤4 GB 切至 `"compact"`）；`maxResolution` 范围 `1`–`4`（默认 `compact` 为 `1`、`quality` 为 `2`）；`textureWarningBytes` 默认 `compact` 20 MiB / 普通 56 MiB。
- **返回值**：查看器实例，含 `mount`、`destroy`、`fit`、`select`、`focusSeat`、`focusEntity`、`moveCenter`、`setPalette`、`setSeatStates`、`patchSeatStates`、`setSeatOverlays`、`patchSeatOverlays`、`prepareOverview`、`trimCaches`、`textureBudget`、`onPick`、`onPickEntity`、`onViewportChange`、`onContextLost`、`onContextRestored`、`onRenderError`。
- **使用示例**：见 [二维选座查看器开发指南](./viewer) 与 [娱乐演出案例](./show)。
- **生命周期**：`createPixiViewer` → `await mount(el)` → 增量更新/交互 → 取消事件订阅 → `destroy()`。
- **异常情况**：文档非法或 `validate` 失败时抛错；`mount` 失败时宿主必须在 `catch` 中调用 `destroy()`；WebGL 丢失触发 `onContextLost`。
- **性能注意事项**：切忌通过销毁重建来刷新状态，一律使用 `patchSeatStates`；空闲时调用 `prepareOverview()` 消除冷回切尖峰；切后台调用 `trimCaches()`。
- **适用业务场景**：演唱会/体育馆 H5 与 PC 选座图、万人会议会场只读查看与定位。

### 2. `mountObjectEditor`

- **功能描述**：挂载无状态受控二维对象编辑器，只发出编辑意图，不直接修改文档或持有权威历史。
- **导入路径**：`@itagan/venue-engine/objects`
- **TypeScript 类型声明**：
  ```ts
  declare function mountObjectEditor(
    host: HTMLElement,
    initial: ObjectSnapshot,
    options: {
      tools?: () => DraftTools;
      draft?: (event: DraftEvent) => void;
      select: (ids: string[]) => void;
      commit: (intent: ObjectIntent) => void;
      onProject?: () => void;
      onRender?: (durationMs: number, dragging: boolean) => void;
      enabled: () => boolean;
      snap: () => boolean;
    }
  ): Promise<{
    update: (next: ObjectSnapshot) => void;
    select: (ids: readonly string[]) => void;
    fit: () => void;
    cancel: () => void;
    destroy: () => void;
    screenPoint(x: number, z: number): { x: number; y: number };
  }>;
  ```
- **参数及默认值**：`initial.geometryRevision` 建议显式传入，仅选择/锁定变更时保持不变；无默认回调。
- **返回值**：`Promise<ObjectEditorInstance>`。
- **使用示例**：见 [二维场馆设计器开发指南](./editing)。
- **生命周期**：`await mountObjectEditor(...)` → 多次 `update(next)` → `cancel()` / `destroy()`。
- **异常情况**：传入新快照会中止进行中的拖动；容器无效或 WebGL 初始化失败时 reject。
- **性能注意事项**：保持 `geometryRevision` 不变可跳过几何重投影，仅刷新选择与锁定框。
- **适用业务场景**：多端协作会议会场编排、由服务端裁决历史与修订的画布。

### 3. `createSceneSession`

- **功能描述**：围绕不可变 `SceneSnapshot` 管理命令预览、提交、锁定检查、插件校验与单调递增修订的撤销/重做历史。
- **导入路径**：`@itagan/venue-engine/scene`
- **TypeScript 类型声明**：
  ```ts
  declare function createSceneSession(
    initial: SceneSnapshot,
    policy?: {
      locked?: (id: string) => boolean;
      lockedPart?: (entityId: string, partId: string) => boolean;
      validate?: (document: VenueDocumentView) => readonly string[];
      historyLimit?: number;
    }
  ): {
    readonly snapshot: SceneSnapshot;
    preview(command: SceneCommand): VenueDocument;
    commit(command: SceneCommand): SceneSnapshot;
    undo(revision: number): SceneSnapshot;
    redo(revision: number): SceneSnapshot;
  };
  ```
- **参数及默认值**：`policy.historyLimit` 默认 `80`。
- **返回值**：会话实例，`snapshot` 只读。
- **使用示例**：见 [命令系统、撤销重做及历史记录](./commands)。
- **生命周期**：每个文档会话创建一次；页面刷新后历史清空，需配合 `openSceneCheckpoints` 恢复确认态。
- **异常情况**：`documentId` 或 `baseRevision` 不匹配、命中锁定、删除含席位实体、`part` 越界或 `validate` 报错时整笔拒绝并抛错。
- **性能注意事项**：未修改实体与座位数组共享引用；`preview` 仍会克隆受影响对象并扫描验证。
- **适用业务场景**：二维/三维共享命令流、单笔多对象/组件原子编辑与本地撤销栈。

### 4. `createAssemblyIndex`

- **功能描述**：构建同楼层组合森林、均匀网格碰撞索引、网格/边缘对齐吸附、房间边界、席位净距、连续扫掠碰撞与局部避让搜索。
- **导入路径**：`@itagan/venue-engine/scene`
- **TypeScript 类型声明**：
  ```ts
  declare function createAssemblyIndex(snapshot: SceneSnapshot): {
    members: (id: AssemblyTarget) => VenueEntity[];
    plan: (id: AssemblyTarget, move: AssemblyMove) => {
      command: SceneCommand;
      collisions: AssemblyCollision[];
      translation: { x: number; y: number; z: number };
    };
    avoid: (id: AssemblyTarget, move: AssemblyMove, step: number, rings?: number) => {
      command: SceneCommand;
      collisions: AssemblyCollision[];
      translation: { x: number; y: number; z: number };
    } | undefined;
  };
  ```
- **参数及默认值**：`avoid` 的 `rings` 默认不超过 SDK 硬上限 `32` 圈；文档存在 `room` 时 `enforceRoom` 默认开启；`continuous` 默认 `false`。
- **返回值**：`plan` 返回 `{ command, collisions, translation }`；`avoid` 无解时返回 `undefined`。
- **使用示例**：见 [组合、嵌套、吸附与碰撞检测指南](./assembly)。
- **生命周期**：每个不可变 `geometryRevision` 创建一次，拖动期间复用同一实例。
- **异常情况**：组合存在环、跨楼层、多父引用或未知 ID 时抛错；`rejectCollisions: true` 时遇碰撞拒绝。
- **性能注意事项**：`continuous: true` 最多二分深度 20 / 约 512 节点，贴边可能保守判碰；不支持多段绕障寻路。
- **适用业务场景**：舞台/桌椅成组拖放、旋转防碰撞、房间出界校验、席位净距检查。

### 5. `createExtensions`

- **功能描述**：按实例组合多插件注册表，提供规则校验、样式叠加、标签覆盖与自定义多边形绘制工具。
- **导入路径**：`@itagan/venue-engine/scene`
- **TypeScript 类型声明**：
  ```ts
  declare function createExtensions(plugins: readonly SceneExtension[]): {
    begin(type: string): PolygonDraft;
    validate(doc: VenueDocument): string[];
    style(id: string, state: Readonly<SeatVisualState>): Readonly<SeatVisualState>;
    label(seat: VenueSeat): string | undefined;
    dispose(): void;
  };
  ```
- **参数及默认值**：无默认值，要求每个 `plugin.key` 与 `tool.type` 唯一且非空。
- **返回值**：扩展注册表实例。
- **使用示例**：见 [插件系统及扩展开发指南](./scene) 与 [自定义对象与组件开发指南](./custom-objects)。
- **生命周期**：先创建 `extensions` → 注入会话/2D/3D → 销毁全部使用者 → 最后调用 `extensions.dispose()`。
- **异常情况**：重复键/工具抛 `RangeError`；`setup()` 失败自动逆序回滚；释放后调用抛 `"扩展已释放"`；多个清理错误合并为 `AggregateError`。
- **性能注意事项**：`style` 与 `label` 在渲染时高频调用，必须保持 O(1) 无副作用。
- **适用业务场景**：音控台/导播台自定义绘制、多租户样式覆盖与业务校验注入。

### 6. `createVisualFeed`

创建和 reset 后 revision 为 -1，表示尚未收到全量，0 是合法的首版。reset 只重置作用域与修订，宿主需清理旧视图并重拉全量。收到 resync 时可通过 onResync 启动同作用域的异步补拉，使用 push(snapshot, true) 恢复。业务库存事件须先由宿主转换为完整的座位视觉值。

- **功能描述**：管理单场次、单几何版本的有序座位视觉状态流，处理迟到包去重与缺口断档重拉。
- **导入路径**：`@itagan/venue-engine/scene`
- **TypeScript 类型声明**：
  ```ts
  declare function createVisualFeed(
    scope: string,
    target: {
      setSeatStates: (states: ReadonlyMap<string, SeatVisualState>) => void;
      patchSeatStates: (changes: Iterable<readonly [string, SeatVisualState | null]>) => void;
    },
    options?: {
      onResync?: (scope: string, lastRevision: number, requiredSnapshotRevision: number) => void;
    }
  ): {
    readonly scope: string;
    readonly revision: number;
    readonly requiredSnapshotRevision: number | undefined;
    reset(nextScope?: string): void;
    push(batch: VisualBatch, full?: boolean): "stale" | "resync" | "applied";
  };
  ```
- `push` 只对当前作用域的有效批次返回上述三个状态。跨 `scope` 或修订号不是非负安全整数时抛出 `VenueError`（`INVALID_ARGUMENT`），不会投递数据、推进修订或解除断档。切换场次时先过滤过期请求，再用新作用域的全量恢复。即使作用域名称相同，重新打开后仍要核对请求代次。
- `full` 默认 `false`。`onResync` 在每轮恢复首次出现 `resync` 时同步通知一次。完整快照被接受或调用 `reset` 后，下一轮可以再次通知。回调需要异步补拉，回调内调用 `push` 或 `reset` 会抛出 `CONFLICT`。回调同步抛错时，下次返回 `resync` 的投递可再次通知。
- **返回值**：`"applied"` | `"stale"` | `"resync"`。
- **使用示例**：见 [娱乐演出场景完整接入案例](./show)。
- **生命周期**：与 `scope`（`documentId + geometryRevision + showId`）绑定，切换场次或几何修订时新建或调用 `reset(nextScope)`，再加载新作用域的权威全量。
- **异常情况**：同作用域乱序返回 `stale` / `resync`。非法修订或作用域不匹配抛出 `INVALID_ARGUMENT`。投递中的嵌套 push/reset 抛出 `CONFLICT`。目标抛错后需重送不低于失败修订的全量。
- **性能注意事项**：直接将差量转交给 `patchSeatStates`，不触发整图重投影。
- **适用业务场景**：WebSocket / SSE 实时演出票态与会议签到状态推送。

### 7. `serializeScene` / `restoreScene` / `openSceneCheckpoints`

- **功能描述**：纯 JSON 快照序列化与验证恢复，以及基于 IndexedDB 的本地双修订（`current` / `previous`）乐观锁存储。
- **导入路径**：`@itagan/venue-engine/scene`
- **TypeScript 类型声明**：
  ```ts
  declare function serializeScene(snapshot: SceneSnapshot): string;
  declare function restoreScene(
    json: string,
    expected?: { documentId: string; minimumRevision?: number }
  ): SceneSnapshot;
  declare function openSceneCheckpoints(name?: string, factory?: IDBFactory): Promise<{
    load(id: string, revision?: "current" | "previous"): Promise<SceneSnapshot | undefined>;
    save(input: SceneSnapshot, expected: number | null): Promise<SceneSnapshot>;
    close(): void;
  }>;
  ```
- **参数及默认值**：`load` 的 `revision` 默认 `"current"`。
- **返回值**：JSON 字符串 / `SceneSnapshot` / 检查点存储句柄。
- **使用示例**：见 [持久化、版本迁移及并发修订指南](./persistence)。
- **生命周期**：使用 `openSceneCheckpoints` 后在退出时调用 `close()`。
- **异常情况**：格式或版本不符抛 `RangeError`；IndexedDB 并发写入 `expected` 不匹配时事务冲突拒绝。
- **性能注意事项**：不持久化撤销栈与动态状态，仅存储确认态几何快照。
- **适用业务场景**：草稿离线暂存、崩溃恢复、导入导出备份与多标签页防覆盖。

### 8. `solveAllocation` / `solveWithDiagnostics` / `diagnoseAllocation` / `validatePreview`

- **功能描述**：面向会议智能排座的约束优化求解器，按“已排人数 → 优先名单人数 → 最低总成本”字典序优化，并提供局部冲突诊断与提交前复验。
- **导入路径**：`@itagan/venue-seating`
- **TypeScript 类型声明**：
  ```ts
  declare const solveAllocation: Solver;
  declare function diagnoseAllocation(input: AllocationRequest): AllocationWitness[];
  declare function solveWithDiagnostics(
    request: AllocationRequest,
    options?: { signal?: AbortSignal; timeoutMs?: number }
  ): Promise<{ complete: boolean; preview: AllocationPreview; witnesses: AllocationWitness[] }>;
  declare function validatePreview(input: AllocationRequest, result: AllocationPreview): void;
  ```
- **参数及默认值**：`timeoutMs` 强烈建议显式指定（如 `2000`–`5000` ms）；`signal` 可用于用户取消。
- **返回值**：`AllocationPreview`（`revision`、`assignments`、`cost`、`unassigned`）及诊断证据列表。
- **使用示例**：见 [智能排座算法与规则配置指南](./seating)。
- **生命周期**：无状态异步函数，可重复调用。
- **异常情况**：非法输入、锁定冲突抛校验错误；超时抛 `TimeoutError`（不代表无解）；取消抛 `AbortError`。
- **性能注意事项**：密集耦合大图在最坏情况下呈指数增长，必须配合 `createWorkerSolver` 或 `createRemoteSolver` 异步执行。
- **适用业务场景**：峰会/宴会智能排座、连座与分桌规则校验、冲突解释。

### 9. `contiguousRun` / `createLookup`

- **功能描述**：`contiguousRun` 执行物理顺序滑窗连座推荐；`createLookup` 提供 NFKC 归一化的精确/前缀/包含查座索引。
- **导入路径**：`@itagan/venue-seating`
- **TypeScript 类型声明**：
  ```ts
  declare function contiguousRun<T extends { id: string }>(
    items: readonly T[],
    count: number,
    adjacent: (a: T, b: T) => boolean,
    cost: (item: T) => number,
    accept?: (items: T[]) => boolean
  ): T[];

  declare function createLookup<T>(
    items: readonly T[],
    fields: (item: T) => readonly [string, ...string[]]
  ): { exact: (text: string) => T[]; search: (text: string) => T[] };
  ```
- **参数及默认值**：无默认值。
- **返回值**：连座推荐数组（无解返回 `[]`）；匹配结果数组（保留重号全部结果）。
- **使用示例**：见 [娱乐演出案例](./show) 与 [查座、搜索与空间定位指南](./lookup)。
- **生命周期**：纯函数 / 不可变索引，随文档修订重建。
- **异常情况**：`items` 若未按物理顺序排序会得到错误相邻结果。
- **性能注意事项**：`contiguousRun` 为 O(n)；`exact` 平均 O(1)。
- **适用业务场景**：演出自动推荐连座、运营端/参会者端重号安全查座。

### 10. `createWorkerSolver` / `solveWorkerJob` / `createRemoteSolver`

- **功能描述**：将排座求解器封装为独占 Web Worker 客户端或自定义传输层的远程 HTTP/RPC 客户端。
- **导入路径**：`@itagan/venue-seating`
- **TypeScript 类型声明**：
  ```ts
  declare function createWorkerSolver(factory: () => Worker): Solver;
  declare function solveWorkerJob(job: Job, solver?: Solver): Promise<Reply>;
  declare function createRemoteSolver(
    transport: (input: AllocationRequest, signal: AbortSignal) => Promise<AllocationPreview>
  ): Solver;
  ```
- **参数及默认值**：`solveWorkerJob` 的 `solver` 默认为 `solveAllocation`。
- **返回值**：符合 `Solver` 签名的异步函数。
- **使用示例**：见 [Worker 与异步计算指南](./worker)。
- **生命周期**：单次请求独占一个 Worker，结束/取消/超时/异常均立即释放。
- **异常情况**：超时或取消会终止 Worker 并 reject；远程响应在返回前自动复验。
- **性能注意事项**：宿主需自行控制并发 Worker 数量上限。
- **适用业务场景**：防止大型排座阻塞浏览器主线程，或对接独立服务端求解集群。

### 11. `createThreeVenue` / `createThreeEditor` / `createTransformHandles`

- **功能描述**：提供基于 Three.js `InstancedMesh` 的只读场景、集成 `SceneSession` 的三维编辑适配器以及交互式轴向/旋转变换手柄。
- **导入路径**：`@itagan/venue-three`
- **TypeScript 类型声明**：详见 [三维 SDK 开发指南](./three) 与 [@itagan/venue-three 完整声明](/reference/three)。
- **参数及默认值**：`chunkSize` 按默认空间分块；`occlusion` 默认关闭（开启后每次最多投射 `limit * 2` 条射线）；手柄 `vertical` 默认 `false`。
- **返回值**：场景组 `group`、拾取 `pick`/`identify`、可见标签 `labels`、聚焦 `focus`、手柄交互方法与 `dispose()`。
- **使用示例**：见 [三维 SDK 开发指南](./three)。
- **生命周期**：必须按 `handles.dispose()` → `editor.dispose()` → 宿主释放外部 `assets` 的顺序清理。
- **异常情况**：命中锁定成员、尺寸越界或启用 `rejectCollisions` 发生碰撞时拒绝提交。
- **性能注意事项**：外部 `assets` 必须使用居中单位几何并由宿主持有释放权；标签由宿主在 2D 层绘制。
- **适用业务场景**：会议室 3D 预览、家具/单席/桌板三维拖拽编排与 2D/3D 双视图联动。

### 12. 根入口、`./geometry`、`./layout`、`./core`、`./editor` 其他常用导出

- **根入口 `.`**：`readPlan`、`toVenueDocument`、`syncVenueDocumentFromPlan`、`validateVenueDocument`、`VenueError`、`isVenueError`、`createVenueErrorFormatter`、`formatVenueError`、`DEFAULT_VENUE_ERROR_MESSAGES`、`createViewer`、`querySeats`、`querySeatIds`、`diffVenueDocuments`、`rebuildEntityFromParametric`、`MAX_PARAMETRIC_SEATS`、`createSeatStateStore`、`diffSeatStates`、`findStandingOverlaps`、`summarizeVenueEntities`、`identityError`、`seatId`。
- **`./geometry`**：`clockwiseDegToYawRad`、`yawRadToClockwiseDeg`、`createSpatialIndex`、`viewportCull`、`gridStep`、`entityBounds`、`documentBounds`、`createMinimapProjection`、`local`、`world`、`rulerTicks`、`pointDistance`。 `rulerTicks` 用于可见区域的屏幕标尺，超过 10,000 个主刻度间隔时按整数倍增大步长。输入无效或刻度索引超出安全整数范围时返回空数组。
- **`./layout`**：`block`、`seats`、`splitRows`、`mergeGrids`、`mergeCurved`、`placeFan`、`buildStands`。
- **`./core`**：`createEditor`（含 `beginTransaction` / `lastChange`）、`createInteraction`、`validate`、`numberConflict`、`clone`、`TOOL_DESCRIPTORS`、`resolveToolDescriptors`、`diffPlanChanges`、`reconcilePlanBlocks`（及类型 `EditorChangeKind`、`EditorChangeSource`、`EditorChangeSet`、`EditorTransaction`）。
- **`./profiles`**：`createSceneViewer`、`resolveSceneConfig`、`createSceneProfiles`、`createEntityRegistry`（及类型 `ScaleProfile`、`EntityRegistry`、`EntitySpec`）。
- **`./editor`**：`VenueEditor`（含 `beginTransaction` / `lastChange` / `toolDescriptors` / `entityRegistry` / `on("change", change)`）、`createScene`、`createEntityRegistry`（转导出部分编辑函数、工具元数据与变更集/事务辅助函数，完整列表见声明页）。

> **单位差异提示（`Plan` 绘图单位 vs `VenueDocument` 米制）**：`Plan`（及 `./layout` 下的 `seats()` / `block()`）使用编辑器绘图单位，经 `toVenueDocument(plan)` 或 `syncVenueDocumentFromPlan(prev, plan, changedBlockIds)` 按 `plan.metersPerUnit` 单向换算为 `VenueDocument` 的世界米制坐标；`rebuildEntityFromParametric`（含 `buildRows` 的 `extra`、间距 `gap`/`step` 与尺寸参数）直接在世界米制下重算，不做反向 `Plan` 写回。

完整导出列表与签名请直接查阅侧边栏“逐入口 API 声明”下的各自动生成页面。

### `@itagan/venue-engine/space`（纯空间策略、净距与视线检查）

- `SpatialPolicy`：`occupiesSpace?`、`reserveFootprint?`、`protected?`、`stackable?`、`pickable?`、`blocksSight?`。
- 策略判定：`contactMode(a, b)`、`isProtected(policy)`、`canStackOn(base, top)`、`isPickable(policy)`、`blocksSight(policy)`。
- 几何原语：`rotate`、`footprint`、`bounds`、`overlaps`、`separation`、`contains`、`intersects`（源自 `solid.ts`，零渲染依赖）。
- 通道净距与视线遮挡：`checkClearance(volumes, minGap)`、`checkSightlines(volumes, sightlines)`；`./scene` 额外提供 `toSpatialVolumes(entities, options?)` 与 `checkEntitySightlines(entities, sightlines, options?)`。

### `@itagan/venue-engine/routing`（多楼层空间寻路）

- **导入路径**：`@itagan/venue-engine/routing`（独立子入口，零渲染依赖，不打入 `./scene`）。
- **核心函数**：`findRoute(document, from, to, options?)` 返回 `RouteResult`（含 `segments: RouteSegment[]` 与总代价 `cost`），支持同楼层 A* 与跨楼层 `FloorConnector` 懒计算 Dijkstra 寻路。
- **行为约束**：启用走廊权重时启发式使用 `Math.min(1, corridorWeight)` 保持可采纳性；禁止单侧斜穿障碍物拐角；支持多边形与圆形障碍物。
- **导出类型**：`RouteEndpoint`、`FloorConnector`、`RouteOptions`、`RouteSegment`、`RouteResult`（完整声明见 [./routing](/reference/routing)）。

### `@itagan/venue-engine/scene`（v2 文档迁移、扩展字段与结构化错误）

- 文档演进：`CURRENT_SCHEMA_VERSION`（`2`）、`migrateVenueDocument(doc)`、`VenueLayer`（含 `visible`/`locked`/`zIndex`）、`VenueUnderlay`。
- 扩展字段校验：`ExtensionPrimitive`、`ExtensionValue`、`isValidExtensionValue(value)`、`isValidExtensionFields(fields)`（限制递归深度 ≤ 4、键/数组 ≤ 64，防止原型污染）。
- 结构化错误：`VenueError`（继承 `Error`，携带只读 `code` 与 `context`，默认英文文案）与 `isVenueError(err, code?)`（下沉自 `@itagan/venue-geometry`，根入口与 `./scene` 均有导出）。

### `@itagan/venue-seating`（独立排座求解与预设包）

- 排座求解与检索：`solveAllocation`、`solveWithDiagnostics`、`diagnoseAllocation`、`contiguousRun`、`createLookup`、`validatePreview`、`createRemoteSolver`、`createWorkerSolver`、`solveWorkerJob`、`adjacentRun`、`createSolverRegistry`、`expandCandidates`、`MAX_EXPANDED_CANDIDATES`。
- 绘图单位预设工厂（宿主显式传入 `name`）：`createRowBlock`、`createRoundTable`、`createRectTable`、`createStandingZone`、`createStage`。
- 米制 `VenueEntity` 预设工厂（直接用于 `VenueDocument`）：`createStageEntity`、`createStandingZoneEntity`、`createRoundTableEntity`、`createRectTableEntity`。

## 只替换已知对象的投影

`createPlanProjection` 从 core 导入。传入可结构化克隆的普通 Plan 数据，响应式代理先由宿主转换。投影器保存独立副本，文档递归冻结，编辑权仍在宿主。只在对象集合、顺序、楼层、比例与样式表不变且变更块完整时使用。

```ts
const projection = createPlanProjection(plan)
const base = projection.document
const next = projection.replace(base, [changedBlock])
```

基准必须是当前实例返回的原引用。过期、克隆或其他实例的基准会触发 CONFLICT。批次包含同一对象两次、未知对象或隐藏槽位 ID 冲突时整批拒绝。允许同批交换 ID。扇形联动自动全量投影。更换数据源、结构调整、丢失变更记录时，传入最新完整 Plan 重建实例。无法保证完整性时继续用 toVenueDocument 或 syncVenueDocumentFromPlan。增量更新仍需按顺序复制引用，耗时随总席数增加。

### 从编辑器读取投影

当宿主已使用 `createEditor`，从 `@itagan/venue-engine/core` 导入 `createEditorProjection`。

```ts
const projection = createEditorProjection(editor)
const stop = editor.on("change", () => render(projection.document))
render(projection.document)
// 宿主卸载时
stop()
projection.dispose()
```

通过编辑器的命令、事务或 `edit` 更新 Plan，在变更通知后读取 `document`。投影按需更新，连续编辑可以合并为一次投影。普通对象编辑复用未变的实体和座位引用。仅参考区变化时，包括拖拽预览、取消及撤销，桥接器核对其余 Plan 内容后复用原实体和座位数组，重新校验并冻结参考区。结构、楼层、比例、名称、配色和其他预览变化保留全量路径。桥接器使用编辑器的序列化规则读取响应式数据，无需额外传入 Vue 或 React 适配器。文档递归冻结，直接改写 Plan 不会产生编辑通知。调用 `dispose()` 后解除订阅并保留最后一次成功读取的文档。

## 几何同步 {#geometry-input}

`/scene` 的 `createSceneSync(target).update(snapshot, input?)` 返回本次是否产生更新。省略第二个参数时仅同步视觉通道。对象编辑器的 `update` 也接受相同的几何字段。

```ts
import { createSceneSync, type GeometryInput } from "@itagan/venue-engine/scene";

const input: GeometryInput = {
  document: doc,
  draftId: "hall-A/open-3",
  geometryRevision: 12,
  previewSequence: 4,
};
const sync = createSceneSync({
  ...visualChannels,
  strictGeometry: import.meta.env.DEV,
  replaceGeometry(document) {
    mountEmptySceneSynchronously(document);
  },
});
sync.update({ markers, seatStates, seatOverlays }, input);
```

示例中的通道和同步挂载函数由宿主提供。每次重新打开都要更换 `draftId`，可选 `floorId` 默认首层。几何变更推进 `geometryRevision`，同一修订的预览推进 `previewSequence`。两者须为非负安全整数。宿主丢弃过期异步结果，SDK 不按序号大小排序。

无几何修订时与独立快照比较。生产环境提供修订后，同草稿、文档 ID、楼层、修订和预览序号会跳过深比较。开发环境可显式启用 `strictGeometry`，发现修订复用时调用 `onGeometryMismatch(draftId, revision)` 或输出警告，并重新应用数据。

几何替换须同步完成，成功时目标各视觉通道应为空，失败时抛错并保留旧目标。异步挂载请等待完成后新建同步器。几何替换时一次传入全部期望的视觉状态，遗漏的通道为空。若视觉回放中途失败，重送同一几何和完整快照即可重试，已确认的几何无需重复替换。

### 场景重建时的视觉引用

传入几何输入后，同步器按最近一次成功替换的文档核对引用。座位状态允许座位和实体 ID，座位覆盖仅接受座位 ID。标记根据锚点检查座位、实体或楼层。已经删除的锚点不会进入回放快照，重定向到无效锚点时会清除旧标记。索引覆盖全部楼层，切换楼层不会丢失其他楼层的有效数据。

`clear()` 清空视觉通道并保留几何基准。`reset()` 同时放弃几何基准和引用检查，待下次传入几何时重新建立。未提供几何时维持原有的视觉同步行为。应用需在宿主侧保留跨场次的权威状态。

## 空间参考区

在 `Plan.features` 保存矩形或简单多边形参考区。每项用唯一 `id` 和 `floorId` 标识，中心位置取所在层 XZ 平面上的米制坐标，宽深以米计，旋转以度计。`toVenueDocument` 投影时复制数据。旧图可以省略此数组。参考区不生成座位，不参与座位拾取。

```ts
import { createEditor, createFeatureTool } from "@itagan/venue-engine/core";
import { createScene } from "@itagan/venue-engine/editor";

const ed = createEditor(plan);
const scene = createScene(ed);
await scene.mount(host);
scene.toolkit.register("zone", createFeatureTool(ed, {
  mode: "draw",
  create: () => ({
    id: crypto.randomUUID(),
    role: "zone",
    name: "参考区",
    style: { stroke: "#127986", dashed: true, dashPx: 8, gapPx: 5 },
  }),
}));
scene.toolkit.activate("zone");
```

按下并拖动创建矩形。宿主可从列表选定目标，将上例工具选项换成 `{ mode: "move", id }` 或 `{ mode: "resize", id }` 并分别注册、激活。缩放固定对角点。一次拖动对应一次撤销，取消操作回滚预览。用 `ed.setFeature(id, value)` 写入除 id 外的完整要素，用 `ed.setFeature(id, null)` 删除。锁定项只允许单独解锁。以当前完整要素 f 调用 `ed.setFeature(f.id, { ...f, locked: false })`，其余字段需保持原值。解锁可撤销，移动、改样式或删除请在解锁后另行执行。工具选择、控件和业务含义由宿主提供。

编辑场景和二维 Viewer 都按内置默认值、主题 `features[role]`、单项 `style` 的顺序逐字段覆盖。`edgeOnly` 只绘制轮廓。线宽、虚线和间隔采用 CSS 像素。可用 `setLayerVisible("features", false)` 隐藏整层。

### 可编辑多边形参考区

绘图平面上的 `inside`、`insidePolygon` 使用 `PointXY`。地面上的 `pointDistance`、`featurePolygon` 和 `createFeatureTool` 的 start、move、end 使用米制 XZ。三维位置的 y 是高程。屏幕像素应先经过相机逆变换，再按场馆比例换算。

从 `@itagan/venue-engine/space` 导入 `footprint` 和 `contains`，用 `contains(footprint(feature), { x, z })` 检查点是否落在参考区。重复查询可复用同一版几何的 footprint。旧矩形使用旋转角，多边形直接使用世界轮廓。边界两侧的射线判定可能不同，需要统一含边语义时请单独判断到边的距离。

构建文档、创建 Viewer 或迁移文档遇到非法空间要素时，捕获 `VenueError` 的 `INVALID_DOCUMENT`，读取 `context.path`、可用时的 `context.featureId` 和 `context.reason`。例如 `outline.length` 表示不足三点，`outline.point` 包括非有限坐标或高程不符，`outline.geometry` 包含自交或退化。其他原因有 features、id、floorId、role、position、bounds、flag、style。交互工具遇到缺轴或非有限值会撤销预览，报 `INVALID_ARGUMENT` 和 `point.xz`。纯函数仍可用于预校验。

使用 `featurePolygon(points, elevation, rotation)` 将楼层 XZ 米制顶点转换为完整几何字段。顶点顺序沿边界排列，末尾不重复首点。支持凹多边形。少于三个点、自交或退化时返回 `undefined`。高度和旋转角默认为零。角度指定外接框和缩放的局部轴，已在世界空间的顶点保持原位。

```ts
import { createEditor, createFeatureTool, featurePolygon } from "@itagan/venue-engine/core";
import { createScene } from "@itagan/venue-engine/editor";

const ed = createEditor(plan);
const scene = createScene(ed);
await scene.mount(host);
const floor = ed.area.value;
const geometry = featurePolygon(
  [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 3, z: 2 }, { x: 0, z: 3 }],
  floor.elevation,
);
if (geometry) {
  const id = "guide";
  ed.setFeature(id, {
    ...geometry, floorId: floor.id, role: "zone", name: "参考区",
    showLabel: false,
    style: { fillAlpha: 0, stroke: "#127986", strokeWidth: 2, dashed: true },
  });
  scene.toolkit.register("vertices", createFeatureTool(ed, { mode: "vertex", id }));
  scene.toolkit.activate("vertices");
}
```

`createScene` 显示当前工具的顶点手柄，默认拾取半径 10 CSS px，也可用 `radiusMeters` 指定米制半径。拖动顶点更新外接框，松手时若形成无效轮廓则回滚。支持整体移动、沿局部轴缩放、撤销、重做和独立锁定。增删顶点时，宿主可更新点列并重新调用 `featurePolygon`，用 `setFeature` 一次提交。

`outline` 保存世界坐标，顶点的 Y 与 `position.y` 一致。自行更新几何时应同时更新轮廓和外接框。绘制与拾取以轮廓为准。参考区沿用场馆下方的独立图层，颜色不依赖座位色带。`showLabel: false` 隐藏 `projectLabels` 返回的参考区名称。填充透明时仍能拾取内部；只需边线拾取时使用 `edgeOnly: true`。Viewer 需要开启 `pickableFeatures`。原有 `boundary` 区块保持原样。

临时轮廓可以在[世界自绘层](./label-design)中从 `@itagan/venue-engine/viewer` 或 `/editor` 入口导入 `drawDashedPolygon`。调用 `drawDashedPolygon(g, points, frame.worldStrokeWidth(7), frame.worldStrokeWidth(4))` 追加闭合路径，再调用 `g.stroke({ color: 0x127986, width: frame.worldStrokeWidth(1) })`。点和虚线长度都采用局部绘图单位。单边超过 8192 个虚线周期时该边回退为实线。
