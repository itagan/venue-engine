# RFC：`Plan` 与 `VenueDocument` 统一参数化文档演进（1.0 预研）

- **状态**：Phase A（`0.14.0-alpha.0`）与 Phase B（`0.15.0-alpha.0`）已落地；Phase C 待 `1.0.0` 评审
- **基线版本**：`venue-engine` `0.15.0-alpha.0`（`schemaVersion: 2`）
- **相关任务**：`reviews/sdk-0.12-optimization-plan.md` Task 3.3

---

## 1. 背景与问题

当前 SDK 存在两套并行的数据模型：

1. **`Plan`（编辑态 / 参数化模型，位于 `venue-placement` / `venue-core`）**：
   - 使用绘图单位，描述 `rows` / `table` / `fan` / `ellipse` / `stadium` 等参数化生成规则。
   - 适用于 PC 排座编辑器中的高频拖拽、行列增删、排号与撤销重做。
2. **`VenueDocument`（发布态 / 世界米制快照，位于 `venue-model`）**：
   - `schemaVersion: 2`，统一 `XZ` 平面米制坐标、`Y` 轴朝上、顺时针角度。
   - 适用于 H5 / 2D `createSceneViewer`、3D `createThreeVenue`、空间校验与跨楼层寻路（`findRoute`）。

**痛点**：
- `Plan` → `VenueDocument` 是一次性单向投影，消费端拿到 `VenueDocument` 后无法还原参数化元数据（如“这是一组弧形 6×12 看台，弧深 4m”），只能看到展开后的 `seats[]`。
- 两个模型各自维护一套样式组、楼层、实体校验逻辑，增加了下游接入与文档理解成本。

---

## 2. 提案：在 `VenueEntity` 上引入可选 `parametric` 元数据

不破坏现有 `schemaVersion: 2` 兼容性，在 `VenueEntity` 上增加可选字段：

```ts
export type BuiltinParametricGenerator =
  | "rows"
  | "table"
  | "fan"
  | "ellipse"
  | "stadium";
export type CustomParametricGenerator = `x-${string}`;
export type ParametricGenerator =
  | BuiltinParametricGenerator
  | CustomParametricGenerator;

export interface ParametricSpec {
  /** 生成器标识，对应 `venue-placement` 的参数化布局类型 */
  generator: ParametricGenerator;
  /** 生成器版本，用于后续算法演进时的兼容迁移 */
  version: number;
  /** 结构化参数载荷，复用 `ExtensionValue` 安全校验 */
  params: Record<string, ExtensionValue>;
}

export interface VenueEntity {
  // ...现有字段保持不变
  parametric?: ParametricSpec;
}
```

### 设计原则
1. **向后兼容**：`parametric` 为可选字段；旧的 `schemaVersion: 2` 文档与只读查看器（`viewer` / `three`）可完全忽略它。
2. **展开态仍为单一事实源**：`seats[]` 依然由投影器写入 `VenueDocument`，消费端无需在首屏重新运行布局求解器，保证 5 万席级毫秒级加载性能。
3. **复用安全校验**：`params` 直接复用 Task 2.1 引入的 `isValidExtensionFields`（嵌套深度上限 4、键数上限 64、防原型污染）。
4. **渐进式编辑闭环**：编辑器未来可直接读取 `entity.parametric` 进行局部参数重算与增量更新，而无需整份 `Plan` 来回转换。

---

## 3. 兼容性与下游迁移成本评估

| 下游项目 | 当前依赖模型 | 短期影响（引入可选字段） | 中期迁移成本 |
|---|---|---|---|
| **`easy-events`（PC）** | `Plan`（`createEditor`） | **零破坏**，无需改动 | **中**：先在 `toVenueDocument(plan)` 中同步写入 `entity.parametric`，再逐步让编辑器支持直接加载带 `parametric` 的 `VenueDocument`。 |
| **`easy-events`（H5）** | `VenueDocument`（`createSceneViewer`） | **零破坏**，直接忽略可选字段 | **低**：无需改动，继续只消费展开后的 `seats[]`。 |
| **`smart-seating-platform`** | `VenueDocument` + `venue-three` + `venue-seating` | **零破坏** | **低**：已基于 `VenueDocument` 构建，可按需在排座/编辑面板中读取 `parametric` 恢复可编辑参数。 |

---

## 4. 分阶段实施路线（建议在 1.0 前评审后启动）

1. **Phase A（已落地 @ `0.14.0-alpha.0`）**：在 `venue-model` 中增加可选 `parametric` 类型与校验，在 `toVenueDocument` 中无损写入，补充往返一致性测试。
2. **Phase B（已落地 @ `0.15.0-alpha.0`）**：放开 `x-*` 自定义生成器命名空间，新增 `VenueSeat.anchorId?: string` 与纯函数 `rebuildEntityFromParametric(entity, existingSeats?, options?)`（不依赖 `Plan`，内置支持 5 种生成器并支持宿主注入 `x-*` 生成器，按 `anchorId` / `(rowIndex, columnIndex)` 保留稳定 ID 与单座覆盖）。
3. **Phase C（1.0.0 待评审）**：评估是否将 `Plan` 降级为兼容导入/导出适配器，统一以 `VenueDocument`（含可选 `parametric`）作为唯一核心文档契约。

---

## 5. 待评审风险与开放问题

- **坐标单位换算**：`Plan` 使用绘图单位，`VenueDocument` 使用米制（`metersPerUnit`）。`parametric.params` 必须统一约定使用**米制**，避免跨文档单位歧义。
- **单座级覆盖（`overrides`）**：当用户手工调整过单个座位的标签、颜色或禁用状态后重新按 `parametric` 展开时，需要明确的合并键策略（建议以稳定的 `(rowIndex, seatIndex)` 为锚点）。
- **体积与序列化开销**：对于万席级大型场馆，只保存块级 `parametric`（每块百字节级），对整体 JSON 体积影响可忽略不计。
