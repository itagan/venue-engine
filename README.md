# venue-engine

独立维护的场馆空间模型、几何、布局、交互与 PixiJS / Three.js 渲染引擎仓库（当前版本 **`0.47.0-rc.2`**）。包含 3 个对外发布包：`@itagan/venue-engine`、`@itagan/venue-seating` 与 `@itagan/venue-three`。历史评审记录见 `reviews/` 目录。

- **文档站点**：https://itagan.github.io/venue-engine/
- **在线 Playground**：https://itagan.github.io/venue-engine/playground/
- **手机性能测试** 在根目录运行 `npm run device:lan`，同一 Wi-Fi 下打开终端打印的页面。详见[真机测试指南](docs/guide/performance.md#用手机测试当前-sdk)。

[架构与职责](docs/guide/architecture.md) · [数据流与修订](docs/guide/data-flow.md) · [状态机与恢复](docs/guide/state-machines.md) · [升级与回退](docs/guide/migration.md)

## 目录结构

- `packages/venue-engine`：核心聚合包，构建产出 **12 个 ESM 入口**与对应 `.d.ts` 类型声明：
  - `.`：纯数据模型、`toVenueDocument` / `syncVenueDocumentFromPlan` / `readPlan`、`rebuildEntityFromParametric`、校验、`VenueError` 与无界面 Viewer（无 DOM、无 PixiJS）
  - `./scene`：共享空间契约、不可变快照、位姿命令、状态流、参数化重算（含 `x-*` 命名空间）与插件生命周期
  - `./space`：独立空间体素、净距（`separation` / `checkClearance`）与视线遮挡检查（无 DOM、无 PixiJS）
  - `./routing`：单楼层/跨楼层室内避障寻路（`findRoute` / `extractRoutingLayout`）
  - `./core`：无界面编辑、显式事务与校验
  - `./geometry`：纯数学计算、旋转换算、视口裁剪与空间索引
  - `./layout`：座位生成、排块拆分/合并、看台与边界填充
  - `./interaction`：手势状态机、框选、对齐与吸附参考线
  - `./viewer`：基于 PixiJS 的只读查看器（支持可选 `pickableFeatures` 只读要素拾取与 `focusSeats` / `focusSelection`）
  - `./profiles`：`createSceneViewer` 通用规模档位（`auto` / `compact` / `balanced` / `high-density`、`createSceneProfiles().define`）、声明式实体注册表（`createEntityRegistry`）与统一输入封装
  - `./objects`：无状态受控对象编辑器（含细粒度视口控制原语、只读预览层与标记投影，推荐新业务与多端协作使用）
  - `./editor`：有状态离线编辑器（支持 `tools` 元数据筛选与 `entityRegistry` 组合渲染）
- `packages/venue-seating`：独立排座求解、连座滑窗、查座、Worker/远程求解与预设工厂包（与主包同版本发布）。
- `packages/venue-three`：独立 Three.js 3D 适配器与编辑器包（与主包同版本发布）。
- `packages/venue-geometry`、`venue-placement`、`venue-interaction`、`venue-model`、`venue-core`、`venue-renderer`：内部 workspace 模块，不单独发布。
- `tests/`：Node 单测、Vitest 用例、浏览器 WebGL E2E、体积/性能预算与 `npm pack` 离线安装验证。
- `docs/`：VitePress 文档站点源码（含自动生成的 `docs/reference/`）。

## 本地开发与验证

```bash
npm ci
npm ci --prefix examples/docs
npm run verify      # 构建 SDK + tsc 类型检查 + 单元测试 + npm pack 离线安装与浏览器验证
```

单独运行：

```bash
npm run build             # 构建 @itagan/venue-engine、@itagan/venue-three、@itagan/venue-seating
npm run typecheck         # 构建 + tsc 严格类型检查 + project references 校验
npm run test:unit         # 并行运行纯 Node 单元测试
npm run test:vitest       # 运行 Vitest 单元测试
npm run test:pack         # 打包并在临时目录离线安装验证 exports、TS、三包元数据与 Chrome 挂载
npm run test:budgets      # 检查各入口 gzip 体积与性能预算
npm run test:viewer-e2e   # 运行浏览器 WebGL E2E（viewer / customize / objects preview）
npm run lint              # ESLint 检查
npm run format:check      # Prettier 格式检查
npm run docs:sync         # 重建并同步自动 API 参考文档
npm run docs:check        # VitePress 构建与文档示例浏览器验证
npm run pack:all          # 校验三包版本与发布元数据并打包至临时目录
```

## 依赖约定

- 独立 3D 包需宿主提供 Three 和同版本核心包。
- 主包唯一的外部可选运行期依赖：`pixi.js >=8.14.0 <9`（`optional peerDependencies`），同时兼容 `easy-events`（`^8.22.0`）与 `smart-seating-platform`（`^8.14.0`）。
- 构建时会校验边界：禁止引入业务应用代码或 UI 框架（Vue / React / Element Plus / Vant）；纯入口禁止引入 `pixi.js` 与渲染器。

## 发布到 npm

三包（`@itagan/venue-engine`、`@itagan/venue-seating`、`@itagan/venue-three`）均已设置为 `"private": false` 并统一版本与 `peerDependencies`。

变更版本后运行 `npm install --package-lock-only`、`npm run docs:sync`，核对版本说明与 `reviews/budgets.json`。体积按每个入口及其本地静态依赖逐文件 gzip 求和，不含外部 peer。Geometry 按原始基线执行，其他入口的体积上限为基线的 104%。

执行 `npm run verify:release` 可复现 CI 和发布前检查。它运行静态检查、构建与类型检查、Node 单测、Vitest、严格 peer 联装、体积与性能预算、覆盖率、浏览器验证、文档和三包打包。发布重试测试使用内存模拟仓库，验收命令不会发布。浏览器用例需可用的 Chrome 和 Playwright Chromium。

## 自动发包（GitHub Actions）

推送与三包版本相符的 `v*` 标签或手动触发 [发布工作流](.github/workflows/publish.yml) 后，先执行上述验收。发布脚本只对明确返回 E404 的版本执行发布，依次处理主包、预设包和 Three 包。已存在的版本必须与本地 tgz 的完整性和对应 dist-tag 一致，发布后再复核三包。查询失败或元数据不符会中止，排查后可重跑同一标签。不要用旧标签覆盖新渠道。

> **首次发布提示（npm Trusted Publishing / OIDC）**：新包（如尚未在 npmjs.com 存在的 `@itagan/venue-seating` / `@itagan/venue-three`）首次创建时，需先由具备发布权限的账号本机手动发布一次并在 npmjs.com 绑定 Trusted Publisher（仓库 `itagan/venue-engine`、workflow `publish.yml`），或在 GitHub Secrets 中配置带 `@itagan` 作用域发布权限的 `NPM_TOKEN`。

发版流程：

```bash
# 1. 同步更新 packages/{venue-engine,venue-seating,venue-three}/package.json 的 version 与 peerDependencies
#    完成版本提交与验证后合并到 main
# 2. 提交并打 tag 推送（tag 必须与三包 version 完全一致）
version=$(git show main:packages/venue-engine/package.json | node -p "JSON.parse(require('fs').readFileSync(0)).version")
git tag "v$version" main
git push --atomic origin main "refs/tags/v$version"
```

- 含 `-alpha.` / `-beta.` / `-rc.` 的版本会自动发布到对应 dist-tag（`alpha` / `beta` / `rc`），无后缀正式版发布到 `latest`。
