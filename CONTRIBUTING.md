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
