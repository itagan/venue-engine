# 开发流程约定

## 分支

- 为保持 `main` 可发布，合并前必须通过 `npm run verify`（源码与 Vitest 用例类型检查、单测、打包、预算）。其中 `tsc -p tests` 检查测试代码。lint 和格式检查单独运行，完整发布检查使用 `npm run verify:release`。
- 每个独立主题一条分支，命名：`feat/*`、`fix/*`、`refactor/*`、`docs/*`、`chore/*`、`release/*`。
- **主题无关时，先把当前分支合并到 `main`，再从最新 `main` 切新分支**，不要在同一分支上堆叠无关改动。
- 同一主题的连续步骤（例如同一文件的分步拆分）可留在同一分支，但每步独立提交。
- 合并使用 `--no-ff`，保留分支历史。

## 提交

- 提交信息：`type(scope): 说明`，例如 `refactor(interaction): split pointer move handler`。
- 格式化、重构、行为变更分开提交；全量格式化提交需登记到 `.git-blame-ignore-revs`。
- 纯重构不得改变行为：同一提交内测试不应需要修改。

## 提交前检查

```bash
npm run lint
npm run format:check
npm run verify
npm run test:viewer-e2e   # 涉及渲染或交互时
```

## 入口体积排查

构建后运行 `npm run test:budgets -- --details` 查看每个入口依赖的本地 JS 文件、各文件 gzip 字节数及剩余预算。Geometry 的 gzip 上限直接使用 `reviews/budgets.json` 中的基线，其余入口仍有 4% 余量。共享分块在单个入口内只计算一次，统计包含静态导入、再导出和字面量动态导入，不含外部 peer 依赖。多个入口可能复用同一分块，不能将其体积直接相加。实际应用打包大小还受按需引入、压缩器和目标环境影响。

## 发布

- 预发布版本（`-alpha`/`-beta`/`-rc`）必须带 `--tag`，不得占用 `latest`。
- 版本号变更单独走 `release/<version>` 分支；本机发布后不要再推同名 `v*` 标签。
- 详见 README「发布」一节。

## 推送

- 合并到 `main` 后再推送；未经确认不使用 `--force`。

## SDK 独立性能复测

先构建当前版本与对照版本，以下脚本在 SDK 根目录运行。浏览器脚本使用本机 Chrome，输出逐行 JSON。测试期间避免并行构建或其他 GPU 任务。

- `node tests/entry-consumption.mjs getSeatPitchStats` 单独打包各入口的代表性符号，核对外部依赖和 gzip。对照旧版时省略新增符号。
- `node tests/render-benchmark.mjs` 采样 500 至 10 万席，设置 `VENUE_PROJECT` 可改测其他工作树。用 `SIZES=60000,100000`、`ROUNDS=3` 选择样本，`LANDSCAPE=1` 改测横屏，`SWIFT=1` 切换软件渲染。以实际 renderer 为准。
- `frames` 依次记录阶段、rAF 间隔、CPU 帧与详情毫秒、重绘席数、待绘块、行纹理字节、座号状态、详情模式、行纹理写入次数和像素、矢量块数。`TRACE_GL=1` 另附 WebGL 调用次数与提交耗时，会干扰计时。排号固定和平移各 12 次，首调单列，各剔除前两次后统计。用 `CENTER_ONLY=1 CENTER_GRID=1 CENTER_THRESHOLD=1 CENTER_SEATS=100000 node tests/viewer-transition.mjs` 独立核对像素。
- `VENUE_PROJECT=../baseline node tests/three-benchmark.mjs` 交替对比两个工作树的 2000 席场景。每次更新 500 席，依次记录操作、同步耗时、到 onRender 的毫秒数、几何体、纹理和程序数量。可加 `SWIFT=1`，比较时保持 Three 版本及设备一致。

## SDK 自验与宿主验收

小步迭代优先在 SDK 内复现和回归。打一个 RC 不自动触发一次宿主升级。发起联调时列明影响范围、SDK 已覆盖的检查和仍需宿主确认的问题。

| 变更 | SDK 侧验证 | 宿主侧动作 |
| --- | --- | --- |
| 内部重构、缓存、分块、体积优化、兼容修复 | 受影响的单测和 `npm run verify`，渲染改动补浏览器测试 | 自验通过且对外行为不变时无需接入 |
| 影响挂载、排号、文字、恢复性能 | SDK 场景对照，保存原始样本，异常先在 SDK 复测 | 仅当问题依赖真实页面、数据或设备时，针对该场景复验 |
| 文档格式、默认行为、公开契约、peer 变化 | 历史样本、声明快照、离线消费者及迁移说明 | 仅联系实际使用该契约的宿主 |
| 宿主特有缺陷、真实持久化、真机输入和 GPU | 提取最小通用复现，回填测试 | 原反馈方补 SDK 无法覆盖的部分 |
| 阶段定版 | `npm run verify:release`，归档版本和证据 | 按风险集中验收一次。后续 RC 只复查变化与未通过项 |

历史回归样本使用匿名合成数据。`tests/fixtures/venue-0.48.json` 来自 0.48.0 旋转排座和多边形参考区，含禁用席、标签、零透明度与显式 false。保留旧样本，避免用当前版本重新生成后掩盖迁移缺陷。测试从临时目录实际安装的三个 tarball 导入公开 API，执行迁移、座距、求解、定位、外观更新和销毁。

### 浏览器场景命令

```bash
# 从源码构建并进行短测
npm run verify:scenarios

# 使用已构建的当前工作树和独立基线，交替采样
npm run test:scenarios -- --full --baseline ../sdk-baseline --rounds 5 --out test-results/comparison

# 只复测具体场景，用新的目录保留原始结果
npm run test:scenarios -- --full --only numeric-100000,letters-100000 --baseline ../sdk-baseline --rounds 7 --out test-results/recheck
```

基线选用最近稳定版或已验收提交，在独立 SDK 工作树执行 `npm ci` 和 `npm run build`。两个工作树均需包含 getSeatPitchStats 及渲染诊断接口。使用本机 Chrome，避免并行构建或 GPU 任务。可设置 `SWIFT=1` 单独测软件渲染。

- CI 已通过 `verify:release` 串行执行 2 千席数字排号、1 万席横屏旧 JSON 混合排号。完整模式测 2 千、6 万和 10 万席，并在 10 万席增加旧图竖横屏、字母、中文排号（第 N 排）和中英混排。汇总的 construct 是同步创建耗时，mountAfterCreate 从创建完成算到挂载完成，mount 为两者总和。peakAnimationCpu 记录动画期 CPU 帧峰值中位数。peakCpu 和 peakDetail 分别取每轮恢复期最高 CPU 帧耗时和详情耗时的中位数。默认短测 1 轮，完整模式 5 轮。
- 默认输出到 `test-results/acceptance/`。每次覆盖同名报告，保留历史时指定独立 `--out`。查看 `summary.json`、原始帧 `samples.jsonl` 和按需组合 `entries.json`。版本和指标按基线、当前排列，单版本只有当前。耗时单位 ms，longFrames 为超过 50 ms 的总次数。
- 核对实际 1.75×、真实动画完成后的可见性和唯一停稳通知、排号非空与固定复用、行纹理预算。跨版额外对照座距与排号数量。断言失败时命令返回非零，未完成的报告不能作为通过证据。
- 至少 3 轮跨版样本才评估性能趋势。中位数同时增加超过 10% 和绝对差值时标为 review。挂载、首次排号、平移、停稳、帧间隔 P95、恢复期详情 CPU 峰值分别采用 3、1、0.2、10、2、2 ms。此为复测提示，非发布预算。存在波动时同机追加到至少 10 轮并保留初始结果。无对照的短测只证明功能通过。
