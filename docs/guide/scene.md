# 插件系统及扩展开发指南

`@itagan/venue-engine/scene` 提供按实例组合的插件注册表 `createExtensions(plugins)`，用于向二维查看器、三维适配器与场景会话统一注入**规则校验**、**样式解析**、**座位标签**和**自定义多边形绘制工具**，而无需修改 SDK 内核。

## `SceneExtension` 接口契约

```ts
interface SceneExtension {
  key: string; // 实例内唯一且非空，重复直接抛 RangeError
  tools?: readonly ObjectTool[]; // 可选自定义多边形工具
  setup?: () => void | (() => void); // 可返回清理函数
  validate?: (document: VenueDocument) => readonly string[];
  style?: (id: string, state: Readonly<SeatVisualState>) => SeatVisualState;
  label?: (seat: VenueSeat) => string | undefined;
  dispose?: () => void;
}
```

## 创建、注入与释放生命周期

```ts
import { createExtensions, createSceneSession, sceneSnapshot } from "@itagan/venue-engine/scene";
import { createPixiViewer } from "@itagan/venue-engine/viewer";
import { createThreeVenue } from "@itagan/venue-three";

const extensions = createExtensions([
  {
    key: "host-rules",
    setup: () => {
      const timer = setInterval(() => {}, 60_000);
      return () => clearInterval(timer);
    },
    validate: (doc) => doc.entities.length > 5000 ? ["实体数超限"] : [],
    style: (_id, state) => (state.flags === 1 ? { color: "#047857" } : {}),
    label: (seat) => seat.seatLabel,
  },
]);

// 同时注入到会话、二维查看器与三维适配器
const session = createSceneSession(sceneSnapshot(doc, 1), {
  validate: extensions.validate,
});
const viewer2d = createPixiViewer(session.snapshot.document, {
  validate: extensions.validate,
  style: extensions.style,
  label: extensions.label,
});
const viewer3d = createThreeVenue(session.snapshot.document, {
  validate: extensions.validate,
  style: extensions.style,
  label: extensions.label,
});

// 销毁顺序：先销毁全部使用者，最后释放扩展
viewer3d.dispose();
viewer2d.destroy();
extensions.dispose();
```

### 异常与回滚保证

1. **初始化失败自动逆序回滚**：若第 N 个插件的 `setup()` 抛错，注册表会立即按逆序执行前 N-1 个插件的清理函数与 `dispose()`。若清理阶段也抛出异常，则合并抛出 `AggregateError`。
2. **释放幂等与完整清理**：多次调用 `dispose()` 安全无副作用；即使某个插件的清理回调抛错，其余清理回调仍会全部执行完毕，最终通过 `AggregateError` 汇总上报。
3. **释放后保护**：调用 `dispose()` 后再访问 `begin()`、`validate()`、`style()` 或 `label()` 会立即抛出 `"扩展已释放"`。
4. **重复键 / 工具名校验**：空 `key`、重复 `key`、空 `tool.type`、重复 `tool.type` 或非正整数 `tool.version` 均直接抛出 `RangeError`。

## 多插件合成顺序

- `validate(doc)`：按注册顺序串联全部插件返回的错误数组，再校验 `entity.extension` 的工具类型、版本与字段。
- `style(id, state)`：按注册顺序通过 `reduce` 合并属性，**后注册的插件字段覆盖先注册的插件**。
- `label(seat)`：按注册顺序求值，**后注册的插件若返回非 `undefined` 值则覆盖前者**。

## 边界与注意事项

- **无序列化函数**：扩展回调只存在于运行期，只有 `VenueEntity.extension` 的纯 JSON 元数据（`type`、`version`、`fields`）会随快照持久化。
- **不提供沙箱脚本**：SDK 不内置动态脚本执行环境或热加载插件市场。
- **性能建议**：`style` 与 `label` 会在渲染更新或标签投影时被高频调用，请保持为纯函数、O(1) 查表，避免在回调内分配大对象或触发网络请求。

## 交叉引用

- [自定义对象与组件开发指南](./custom-objects)
- [命令系统、撤销重做及历史记录](./commands)
- [逐入口 API 声明：./scene](/reference/scene)
