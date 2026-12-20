# 0.5.0-local.0 第四轮 SDK 重构与验证

以 [0.4.0-local.0](sdk-0.4.md) 为基线，保留旧包与 `.sdk-local/v04-source` 源码。两个包在 SDK 的 feat/sdk-next 工作树构建。两个应用仅在 .sdk-local 下的 test/sdk-local-02 临时工作树离线替换 node_modules，未发布 npm、未推送、未修改正式应用依赖。

## 验收结论

五万和十万席直排座位的持续平移、批量改色均通过 **p95 低于 20 ms** 的门槛。该口径延续上轮报告。仍有少量单帧超过 20 ms，最长 26.1 ms。没有将这个目标外推至所有设备、所有渲染方式和任意编辑操作。

[实测数据](sdk-0.5-metrics.json) 来自本机无头 Chrome 和本地安装包。单看台、640 × 480、每块最多 128 席，详情倍率 2。每个样本连续 30 秒平移，每 100 ms 更新 100 席，交替集中和分散更新。两档交替重复三次，每次 1,801 帧、300 批。表格每格为整体帧间隔 p95 / 含更新帧间隔 p95，单位为毫秒。

| 席位 | 0.4 同机复测 | 0.5 第一轮 | 第二轮 | 第三轮 | 加压至每帧更新 100 席 |
|---|---:|---:|---:|---:|---:|
| 5 万 | 21.4 / 22.7 | 18.2 / 18.5 | 18.1 / 18.7 | 17.9 / 18.7 | 18.2 / 18.2 |
| 10 万 | 21.5 / 22.7 | 18.0 / 18.5 | 18.2 / 18.8 | 17.6 / 17.8 | 17.3 / 17.3 |

每帧更新另各跑一轮，各 1,801 批。五万席有 23 帧达到或超过 20 ms，十万席有 4 帧。统计为调用至下一次 requestAnimationFrame 的时间，包含浏览器调度。不能从该值推出物理屏幕呈现时间。总览选座到第二次 RAF 仍约 34 ms。

## 1　GPU 分片上传

[上传实现](../packages/venue-renderer/src/upload.ts) 在已有总览纹理上划分 128 × 128 像素网格，合并每格内变更的最小包围矩形，处理跨格和边缘裁剪。使用 WebGL 2 texSubImage2D 上传，结束恢复纹理绑定、跳行、跳列、翻转和预乘状态。不支持的上下文、纹理格式、超过 192 个矩形或超过半幅面积回退 Pixi 全量更新。大批量与调色板变更沿用整图重建。

| 20 批，每批 100 席 | 子上传次数 | 子上传像素合计 | 整图等效像素 | 减少 |
|---|---:|---:|---:|---:|
| 5 万 | 431 | 1,277,781 | 188,743,680 | 99.32% |
| 10 万 | 391 | 862,085 | 188,866,580 | 99.54% |

统计的是 WebGL API 请求更新的像素面积，驱动内部传输量与显存占用未测。默认加速下 GPU 读回与同一张 Canvas 源图的预乘 RGBA 最大差为 0。另起一次全图重绘会在边缘产生差异，默认加速下两档最大差分别为 29 和 34 个色阶。单独关闭 Canvas 2D 加速后对照全图最大差为 0 和 1。已验证超过 256 个稀疏变更后的全量回退和后续恢复。

## 2　详情交互

[分块缓存](../packages/venue-renderer/src/row-raster.ts) 依屏幕分辨率生成直排座位图，更新颜色时复用纹理。单块上限 70,000 像素，每个绘制层合计最多 6,291,456 像素。超出预算、旋转排、异形看台、特殊图标、选中标记及复杂标签按原矢量路径绘制。命中查询和 seatId 仍由空间模型提供。单席更新测试只重画 17 席。

代价是纹理数量增加。十万席挂载、聚焦、销毁 12 轮，创建和删除纹理调用各 996 次，画布残留为零，显式 GC 后 JS 堆从 33,044,882 增至 33,822,307 字节。下一步需复测高 DPR 真机、长时间缩放、复杂文字和混合桌椅。大规模曲排、复杂图标及三维编辑尚未达到同等验证覆盖。

## 3　自定义对象历史

[场景会话](../packages/venue-engine/src/session.ts) 支持在同一修订提交对象和位姿变更。objects 可 add、replace、remove。替换保持 ID，形状可通过插件绘制后替换。结构变更保留实体顺序和不可变引用，未改变的座位数组共享。自定义对象是带 extension 的无座 stage 多边形。禁止直接删除持有席位的实体，避免产生悬空分配。锁定、版本及宿主校验适用于预览、提交、撤销和重做。新的提交清空重做分支。历史默认 80 步，存于会话内存。

```ts
const session = createSceneSession(sceneSnapshot(doc, 0), extensions)
const entity = draft.finish("sound-1", floorId, 0, { channels: 24 })
const command = {
  documentId: doc.id, baseRevision: 0,
  objects: [{ op: "add" as const, entity }]
}
const preview = session.preview(command)
const saved = session.commit(command)
const restored = session.undo(saved.geometryRevision)
session.redo(restored.geometryRevision)
```

## 4　复杂智能排座

规则 pairs 增加 adjacent 与 nonadjacent，neighbors 由宿主显式提供无向边。仅双方均获席位时约束生效。未提供邻接图时拒绝上述规则。可叠加同桌、分桌、桌组上限、优先人员和锁定。求解前传播固定条件，按共享候选席和耦合规则用并查集拆分独立问题。冲突分支限制候选席位，汇总后复核。优化顺序为已排人数、已排优先人数、总成本。

120 组耦合规则与穷举结果一致。200 个独立邻座组共 400 人全部入座，总代价 200，耗时约 17.5 ms。万人、19,000 条候选边、1,000 个锁定和 1,000 个桌组限额样本约 49.5 ms。后者主要靠锁定剪枝。单一密集耦合问题仍可能产生指数搜索，保留超时和取消。求解结果为预览，宿主负责授权和持久化。

## 5　3D 组件级编辑

[三维编辑器](../packages/venue-three/src/index.ts) 默认拖动整件家具。传入 beginDrag(ray, "component") 可单独移动和旋转座位，或移动带稳定 id 的组合桌面部件。components 可以修改部件局部 x、z、宽度、深度和高度，部件沿父桌局部轴移动，禁止超出父桌范围。支持 lockedPart，以及父对象和席位锁定。未命名部件只随父对象移动。结构变化时重新构造模型，保留外层 Group、当前楼层和显示状态。普通位姿更新保留实例及材质。

```ts
const drag = editor.beginDrag(startRay, "component")
if (drag) {
  const command = drag(endRay)
  editor.preview(command)
  // 确认后提交。放弃时调用 editor.cancel()
  const snapshot = editor.commit(command)
  const two = createViewer(snapshot.document)
}
```

二维和三维使用同一份文档修订。单席调整不会自动重排相邻席位，宿主应按业务检查碰撞和通道。此轮提供 SDK 操作接口和临时应用测试，未上线完整的三维手柄界面。

## 双平台接入

- SDK 的 npm run verify 通过，含类型、单元、离线安装、浏览器、Worker、HTTP 服务及三维测试。
- Easy Events 的 typecheck、core、scenarios、HTTP、contract、PC、H5 通过。PC 导出样本验证音控台增改删及撤销重做。H5 覆盖 360、390、430 像素，390 × 844 无头 Chrome 十万席投影 31.6 ms、挂载 91 ms，20 次销毁无残留画布。内置浏览器在 [本地移动预览](http://127.0.0.1:4859/) 选择 demo-b 105 看台 A 排 10、11 座共 2,360 元，模拟冲突后只保留 11 座 1,180 元。demo-a WebGL 失败后仍能通过列表选择 880 元座位。
- Easy Events 整库仍有两项既有失败。test:docs 指向不存在的 packages/venue-core/src/editor.ts，test:data 检出 PC App.vue 直接访问 localStorage。未改动这两项检查。
- 会议管理端 53 个文件 301 项测试通过，类型、普通构建、Sites、Pixi 构建、sdk:check 通过。47 席样本 Worker 试排三人，前两人被安排在相邻的圆桌 02、03 号，第三人分桌。单席移动后二维定位一致，锁定批次整体拒绝。万人编辑样本使用 SwiftShader，加载 375 ms，帧间隔 p95 为 16.8 ms。预览服务曾缓存旧版 Worker，刷新脚本已触发临时配置重载，内置浏览器重新打开[会议验证页](http://127.0.0.1:5191/?allocation)后核对 47 席通过，圆桌 02 号定位正确。试排未写入人员分配。
- 使用合成数据及本地设计样本，未操作生产环境。临时联调未提交、合并或发布。会议自动化截图保存在临时工作树 apps/admin-web/test-results，内置浏览器未留图。旧包和新包均保留在 .sdk-local。

## 复现和下一步

```sh
npm run verify
bash tests/scale.sh
bash tests/refresh-local.sh
```

[性能脚本](../tests/scale.sh) 串行执行三轮交替采样、逐帧加压、GPU 回读和资源释放检查。本轮分别执行了对应命令并核验门槛。每次 30 秒至少采集 1,500 帧，常规更新至少 299 批，逐帧模式要求每帧一批。任一整体或更新帧 p95 达到 20 ms 即失败。该门槛只适用于本轮基准环境。

后续优先验证移动真机和低端 GPU 长时压测，降低纹理创建频率，扩展曲排和旋转标签缓存。随后处理大规模单连通排座约束与三维组件碰撞、吸附和业务手柄接入。
