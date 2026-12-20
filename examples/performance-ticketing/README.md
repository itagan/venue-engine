# 娱乐演出选座购票最小示例

本示例仅通过公开 ESM 入口（`@itagan/venue-engine/scene` 与 `@itagan/venue-seating`）演示演出选座购票的最小无界面闭环：

1. 使用 `@itagan/venue-seating` 米制预设工厂构造舞台与站区（业务名称由宿主显式传入）。
2. 使用 `parseVenueDocument` + `migrateVenueDocument` 校验并升级至 `schemaVersion: 2`。
3. 使用 `checkEntitySightlines` 校验观众席到舞台的 2.5D 视线无遮挡。
4. 使用 `contiguousRun` 在避开过道与已售席位的前提下推荐 3 连座。
5. 使用 `createSeatStateStore`、`createLookup` 与 `createViewer` 完成动态状态染色、查座与选中。

```bash
node examples/performance-ticketing/demo.mjs
```
