import type {
  GeometryInput,
  GeometryChecks,
} from "@itagan/venue-model/scene-sync";
import type { MarkerOptions } from "@itagan/venue-model/markers";
import type { CacheBudget } from "./cache-budget";
import type { DraftingTheme, DraftEvent, DraftTools } from "./drafting";
import type { EditorHandleTheme } from "./editor-handles";
import type { EntityRegistry } from "./entity-registry";
import type { ViewerRenderHooks, ViewerTheme } from "./theme";

export type ObjectSnapshot = GeometryInput & {
  revision: number;
  selection: readonly string[];
  locked: readonly string[];
};

export type ObjectIntent = {
  draftId: string;
  revision: number;
  ids: string[];
  dx: number;
  dz: number;
  degrees: number;
};

export type ObjectEditorOptions = GeometryChecks & {
  cacheBudget?: CacheBudget;
  /** Optional device pixel ratio cap (1–4). Defaults to 2. */
  maxResolution?: number;
  tools?: () => DraftTools;
  draft?: (event: DraftEvent) => void;
  select: (ids: string[]) => void;
  commit: (intent: ObjectIntent) => void;
  /** CPU time through Pixi command submission, not GPU presentation. */
  onProject?: () => void;
  /** Custom layer drawing errors. */
  onError?: (error: unknown) => void;
  onRender?: (durationMs: number, dragging: boolean) => void;
  /**
   * Fired after initial mount completes whenever the camera viewport
   * (`floorId`, `scale`, `x`, `y`) changes (e.g. pan, zoom, fit, floor switch).
   * Safe for calling `projectMarkers()` to sync external DOM overlays.
   */
  onViewChange?: (view: {
    floorId: string;
    scale: number;
    x: number;
    y: number;
  }) => void;
  enabled: () => boolean;
  snap: () => boolean;
  /** 可覆盖的无障碍标签与键盘微调提示文案 */
  labels?: {
    canvasAriaLabel?: string;
    nudgeHint?: (stepM: number, ticks: number) => string;
  };
  /** 可覆盖编辑手柄与辅助标尺配色 */
  theme?: EditorHandleTheme &
    DraftingTheme &
    Pick<ViewerTheme, "room" | "features">;
  /** 只读绘制 `doc.room` 房间边界层（默认 true，不可拾取） */
  showRoom?: boolean;
  /** 只读绘制 `doc.features` 空间要素层（默认 true，不可拾取） */
  showFeatures?: boolean;
  /**
   * 自定义实体绘制钩子，与 `createPixiViewer` / `createSceneViewer` 的
   * `ViewerRenderHooks["drawEntity"]` 完全同构。返回 `true` 接管绘制，
   * 返回 `false`/`void` 回退默认绘制。
   */
  renderHooks?: Pick<ViewerRenderHooks, "drawEntity">;
  /** Declarative entity capability & 2D draw registry composed with `renderHooks`. */
  entityRegistry?: EntityRegistry;
  /** `projectMarkers()` 的避让/间距/样式配置，语义同 `createSceneViewer`。 */
  markers?: MarkerOptions;
  /** 未处于拖拽/绘制/微调预览时按下 `Escape`，是否自动触发 `select([])` 清空选区（默认 false）。 */
  clearSelectionOnEscape?: boolean;
};
