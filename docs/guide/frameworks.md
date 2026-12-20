# Vue 2.7、Vue 3、React 与原生 TypeScript 接入示例

SDK 完全不依赖任何 UI 框架。接入任意前端框架的核心原则只有三条：

1. **挂载容器必须已接入文档流且具有非零宽高**。
2. **在客户端生命周期内动态或延迟挂载渲染器**（SSR 项目禁止在服务端导入 `./viewer`、`./objects`、`./editor`、`@itagan/venue-three`）。
3. **在组件卸载时严格执行异步取消与 `destroy()` / `dispose()`**，防止竞态挂载造成画布泄漏。

以下全部示例均来自仓库 `examples/docs/`，并由 `npm run docs:examples` 执行 TypeScript 类型检查与无头 Chrome 挂载/卸载断言。

## 原生 TypeScript 挂载封装（`examples/docs/frameworks.ts`）

<<< ../../examples/docs/frameworks.ts

## Vue 2.7（`examples/docs/vue2.ts`）

<<< ../../examples/docs/vue2.ts

## Vue 3（`examples/docs/vue3.ts`）

<<< ../../examples/docs/vue3.ts

## React（`examples/docs/react.ts`）

<<< ../../examples/docs/react.ts

## 框架接入常见陷阱

- **StrictMode 双重挂载（React 18+）**：`useEffect` 会执行“挂载 → 卸载 → 再挂载”。务必在 `cleanup` 中标记 `disposed = true`，待异步 `viewer.mount()` 完成后若发现已取消则立即 `viewer.destroy()`。
- **响应式代理包裹（Vue 3 `reactive` / `ref`）**：**不要**把 `VenueDocument`、`SceneSnapshot`、查看器实例或 Three.js 对象放入深层 `reactive()` / `ref()`。请使用 `shallowRef` 或普通变量持有，避免 Proxy 拦截导致性能骤降与类型冲突。
- **容器尺寸为 0**：放在 Tab 或弹窗内的画布应在弹窗打开且动画/布局完成后再挂载，或在可见后调用 `viewer.fit()`。

## 交叉引用

- [快速入门与安装指南](./getting-started)
- [娱乐演出场景完整接入案例](./show)
- [会议会场及智能排座完整接入案例](./meeting-case)
