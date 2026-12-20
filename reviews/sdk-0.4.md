# 0.4.0-local.0 第三轮 SDK 重构与两端验证

本轮从 0.3.0-local.0 开始。两个包都只做离线打包，原包和基线源码保存在工作区父目录的 `.sdk-local/`。SDK 位于 `feat/sdk-next`，应用联调仅使用两个 `test/sdk-local-02` 工作树。没有发布 npm、推送分支、改写正式应用依赖或写入真实业务数据。

## 1　五万至十万席交互

[原始指标](sdk-0.4-metrics.json) 中 old 是基线，new 是首次改造，firstPass 是首轮联调前采样，final 是补充优化后的采样。桌面无头 Chrome、640 × 480、单看台、每块至多 128 席。时间单位为毫秒。总览选座取 10 次选择到第二个 RAF 的 p95，样本较少，相当于这 10 次中的最大值。每次连续平移 30 秒，300 批，每批 100 席，在集中和分散更新之间交替。RAF 间隔不代表屏幕实际呈现时间。

| 席位 | 版本 | 加载 | 总览选座 p95 | 短平移 p95 | 持续平移 p95 | 含更新帧 p95 | 最长帧 |
|---|---|---:|---:|---:|---:|---:|---:|
| 5 万 | 0.3 | 67.2 | 166.6 | 19.7 | 19.9 | 20.7 | 28.7 |
| 5 万 | 0.4 初版 | 60.3 | 34.0 | 19.0 | 19.9 | 22.4 | 34.8 |
| 5 万 | 0.4 最终 | 48.9 | 34.6 | 20.4 | 21.8 | 22.8 | 39.8 |
| 10 万 | 0.3 | 120.8 | 302.7 | 29.1 | 20.0 | 20.0 | 32.5 |
| 10 万 | 0.4 初版 | 104.3 | 33.4 | 22.2 | 20.2 | 23.2 | 36.2 |
| 10 万 | 0.4 最终 | 102.7 | 33.6 | 20.9 | 21.1 | 22.7 | 37.0 |

总览此前会把选中座位所在的整座看台改成矢量绘制。现在由单独图层绘制选中席位，按楼层与调色板标识缓存纹理，按视口网格缓存可见块，使用现有分块索引定位大看台命中点，静止时停用持续绘制。回归测试检查总览选择不重画矢量座位，详情单席变更只重画 17 席，命中 ID 一致。

**仍有性能风险。** 两档含更新帧均比基线慢，未稳定达到 20 ms。首次改造的五万席样本还有 110.8 ms 长帧。运行时后台任务、垃圾回收及浏览器调度会影响单轮数据。详情分块在仅有颜色和透明度变化时保留文字实例。复测未证明持续平移有稳定改善。下一步应分开采集图形重建、文字排版、纹理上传和帧等待耗时，再做同设备交错重复采样。

### 补充优化与像素对照

同一帧按 seatId 合并总览行座变更，按整数像素矩形裁剪，并按原始顺序重画交叠图形。每批积累超过 256 个座位、非行座类型、缺少分块索引或超过半数块受影响时回退整层。调色板更新也会重建。以 Canvas 的 14 × 14 席位填充调用为计数，20 批交替更新，每批 100 席。正常加速模式在补充优化前后单独采样，包含测试计数开销。

| 规模 | 原填充次数 | 集中更新 | 分散更新 | 到下一 RAF 的 p95 | 到第二 RAF 的 p95 |
|---|---:|---:|---:|---:|---:|
| 5 万 | 50,000 | 238 | 3,559 | 23.5 → 20.0 ms | 34.2 → 34.5 ms |
| 10 万 | 100,000 | 357 | 5,500 | 29.6 → 20.6 ms | 34.4 → 33.8 ms |

上述改进减少 Canvas 绘制工作。Pixi 仍通知整张纹理更新，第二帧耗时变化很小。正常加速模式全量重画自身也会出现像素差异。独立正确性测试关闭 Canvas 2D 硬件加速，逐像素比较预乘 RGBA，五万席完全一致，十万席最大误差 1/255。允许裁剪边缘一个色阶的舍入差。另测 300 席触发全量回退后恢复局部重绘。

十万席独立循环 12 次，每次挂载、聚焦、销毁并显式 GC，画布残留为零。JS 堆从 34,416,582 到 34,944,823 字节。WebGL 创建和删除纹理调用各 48 次。该计数无法说明驱动实际释放了多少显存。压力测试里的 heapReady 和 heapEnd 未强制 GC，不用于判断泄漏。

## 2　自定义对象和插件

`/scene` 新增按类型和版本注册的多边形工具。对象使用 stage 基础几何，extension 保存类型、版本及字符串、有限数值或布尔字段。XZ 世界坐标以米计，支持凹形，最多 512 个顶点。完成时拒绝重复点、退化和自交。草稿可 undo、cancel，完成后由宿主加入新文档并创建快照。当前位姿命令历史只覆盖已有实体，新增和删除的历史由宿主管理。

```ts
import { createExtensions, sceneSnapshot } from "@itagan/venue-engine/scene"

const extensions = createExtensions([{
  key: "show",
  tools: [{
    type: "sound", version: 1,
    describe: () => ({ name: "音控台", color: "#34495e", height: 1 })
  }]
}])
const draft = extensions.begin("sound")
draft.add(0, 0)
draft.add(2, 0)
draft.add(2, 1)
const item = draft.finish("mix-1", doc.floors[0].id, 0, { channels: 24 })
const next = sceneSnapshot({ ...doc, entities: [...doc.entities, item] }, revision + 1)
const issues = extensions.validate(next.document)
if (issues.length) throw new Error(issues.join("，"))
```

注册表可传给二维和三维适配器。插件 setup 可返回清理函数，初始化失败按逆序回滚。宿主在销毁全部使用者后调用 extensions.dispose()。字段业务校验由工具 describe 或插件 validate 负责。任意脚本、带孔多边形和自动版本迁移不在本轮范围。

## 3　智能排座

在 rules 中传入 `limits: [{table: "T1", people: ["a","b","c"], max: 2}]`，可以与同桌、分桌、锁定、优先级叠加。根据锁定和满额桌提前删除不可行边。超额时按离桌人员分支，延迟生成子问题。预检、求解和结果复验共用约束。40 组小规模随机问题与穷举对照。

[万人基准](../tests/solver-limits.mjs) 有 1.9 万条候选边、1,000 个锁定席位和 1,000 条限额，耗时 54.2 ms。该样本可通过锁定剪枝直接消除冲突，密集耦合规则仍可能出现指数搜索，必须设置超时。

[独立服务示例](../examples/solver/server.mjs) 由 Node 运行，默认仅监听 127.0.0.1 的 8787 端口，POST /solve。4 MiB、两个并发任务、求解时限 3 秒，拒绝带 Origin 的请求。适合本机 Node 客户端测试。createRemoteSolver 接受宿主提供的传输函数，并复验修订、分配、成本和约束。会议浏览器仍使用独立 Worker。服务只返回预览，生产接入还需要鉴权、跨用户并发锁、修订比较和发布事务。

## 4　三维编辑

`createThreeEditor(snapshot, options)` 复用场景会话。beginDrag(ray) 返回生成命令的函数，传入新射线和可选旋转角，preview 预览，cancel 还原，commit 返回供二维使用的快照。undo、redo 要求当前修订。整桌移动保留席位 ID、颜色与实例编号，只更新受影响实例矩阵和包围球。预览仍复制并扫描场景数组，跨远距离移动不会重新分块，尚未验证十万席连续三维编辑。

异形对象按局部轮廓拉伸。可选 occlusion 使用射线过滤遮挡标签，每次最多尝试标签限额两倍的射线。内建几何由 SDK 释放，外部模型由宿主管理。当前提供编辑 API，应用侧手柄和完整三维工作台仍需后续接入。

## 5　临时应用验证

| 范围 | 结果 |
|---|---|
| SDK | npm run verify 通过，覆盖类型、单元、离线安装、Worker、HTTP 求解、浏览器二维与 WebGL 绘制 |
| Easy Events | typecheck、core、scenarios、HTTP、contract、H5、PC 通过。PC 导出样本加入自定义音控对象后复验稳定席位。H5 自动化覆盖 360、390、430 像素 |
| 会议平台 | check、53 个文件 300 项测试、普通构建、Sites、Pixi 构建、sdk:check 通过。47 席核对、三人带桌组上限试排、三维整桌移动与二维定位、旧修订拒绝、撤销通过 |
| 会议万人样本 | 1440 × 900 SwiftShader，加载 339 ms，54.4 FPS，帧间隔 p95 为 16.7 ms，编辑确认 113 ms |

演出端 390 × 844 无头 Chrome 分块样本，最终十万席投影 30.6 ms，挂载 85 ms。100 席更新到下一 RAF 首轮为 14.8 ms，复测单次为 0.5 ms，受帧相位影响，不能推断为稳定延迟。20 次挂载销毁无画布残留。内置浏览器在 390 宽的 demo-b 选择 105 看台两连座，A 排 10、11 座合计 2,360 元，移除后模拟 409 冲突并清空。360 宽的 demo-a 模拟 WebGL 失败后，列表可选 A 排 1 座。会议开发预览补充 PixiJS 和 eventemitter3 预构建后，查找圆桌 01 号定位到 ROUND_TABLE-ring-1。内置浏览器走查未保存截图。会议自动化截图位于临时工作树 apps/admin-web/test-results/。

**未通过项与证据边界。** Easy Events 的 test:docs 仍引用已移除的 packages/venue-core/src/editor.ts，test:data 仍检测到 PC App.vue 直接访问存储。这两项在前轮已存在，保留原检查，整库验收未通过。会议验证页构建仍有大于 500 kB 的分块警告。没有连接可用的移动真机，使用本地设计样本和合成负载，未获取生产数据或实测物理 GPU 显存。

### 复现

```sh
npm run verify
VENUE_STRESS=1 VENUE_SIZE=50000 node tests/sdk-pack.mjs
VENUE_STRESS=1 VENUE_SIZE=100000 node tests/sdk-pack.mjs
VENUE_ATLAS=1 VENUE_SIZE=100000 node tests/sdk-pack.mjs
VENUE_PIXELS=1 VENUE_SIZE=100000 node tests/sdk-pack.mjs
VENUE_MEMORY=1 VENUE_SIZE=100000 node tests/sdk-pack.mjs
node tests/solver-limits.mjs
bash tests/refresh-local.sh
```

最后一条仅刷新已存在的两个临时工作树。重新安装应用依赖后需重新刷新。演出端在 apps/h5 执行 node tests/bench.mjs，会议端在 apps/admin-web 执行 npm run sdk:check。
