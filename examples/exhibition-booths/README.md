# 展位图（非排座空间场景）最小示例

本示例仅依赖 `@itagan/venue-engine/scene`（零排座包、零 PixiJS、零 Three.js），演示非座位空间场景如何直接使用通用底座：

1. 使用 `schemaVersion: 2` 文档的 `layers`、`underlays` 与 `kind: "object"` + `extension` + `outline` 建模展位。
2. 使用 `toSpatialVolumes` 与 `checkClearance` 执行通道最小净宽（消防间距）只读检查。
3. 使用 `createSceneSession` 校验锁定展位拒绝（按 `isVenueError(err, "ENTITY_LOCKED")` 捕获），并移动未锁定展位以满足通道净宽。

```bash
node examples/exhibition-booths/demo.mjs
```
