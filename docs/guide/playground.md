# Playground 与性能测试

Playground 是一个零业务依赖的独立演示应用，直接消费 `@itagan/venue-engine` 的 `.`、`./layout`、`./viewer` 与 `./editor` 入口。

## 在线体验

👉 [打开在线 Playground](https://itagan.github.io/venue-engine/playground/)

支持：
- **双模式切换**：浏览选座（`createPixiViewer`）与编辑布局（`VenueEditor`），均已接入中文 `labels` 配置与英文 `layout: "fan"` 枚举
- **悬停实时提示**：浏览模式下通过 `viewer.onHover` 在提示栏实时展示当前悬停席位（区域 · 排 · 座）
- **4 档场馆规模**：1,000 / 10,000 / 50,000 / 100,000 座
- **桌面与移动端手势**：鼠标点选/拖移、双指缩放、手势取消防误触
- **内置性能基准**：一键采样首次显示、平移帧间隔、缩放帧间隔与命中检测耗时，支持导出 JSON

## 本地运行与测试

在 `venue-engine` 仓库根目录执行：

```bash
npm run dev:playground    # 启动本地开发服务（默认 http://localhost:5190）
npm run build:playground  # 类型检查并构建 Playground
npm run test:playground   # 运行 Playwright 桌面 + 移动端端到端回归
```
