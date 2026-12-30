# SDK 功能演示与性能测试

[打开在线演示目录](https://itagan.github.io/venue-engine/playground/)。每个模块可直接打开，使用独立的本地示例数据。

| 模块 | 可以体验 |
|---|---|
| [二维浏览](https://itagan.github.io/venue-engine/playground/workbench.html?demo=viewer) | 定位座位、排号条、座位主题与导引覆盖层 |
| [布局编辑](https://itagan.github.io/venue-engine/playground/workbench.html?demo=editor) | 绘制座排、撤销重做、净距和布局预检 |
| [三维场馆](https://itagan.github.io/venue-engine/playground/workbench.html?demo=three) | 环绕观察并模拟售控，切换二维视图检查状态 |
| [连座与售控](https://itagan.github.io/venue-engine/playground/workbench.html?demo=seating) | 模拟已售和预留后推荐 2 或 3 个连续可用座位 |
| [命令与修订](https://itagan.github.io/venue-engine/playground/lab.html?demo=commands) | 预览、提交、撤销、重做，以及旧修订冲突 |
| [视觉同步](https://itagan.github.io/venue-engine/playground/lab.html?demo=feed) | 逐条发送批次，验证断档补拉、过期消息与恢复 |

[渲染性能工作台](https://itagan.github.io/venue-engine/playground/workbench.html)继续提供原有规模档位、采样指标和 JSON 导出。[真机性能测试](https://itagan.github.io/venue-engine/playground/device.html)用于移动设备采样。见[性能和诊断](./performance)。

## 本地运行与测试

在仓库根目录执行以下命令。

```bash
npm run dev:playground    # 本地演示目录 http://localhost:5190
npm run build:playground  # 类型检查和构建
npm run test:playground   # 功能演示、原工作台和真机页回归
```
