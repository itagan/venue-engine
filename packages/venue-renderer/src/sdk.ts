export { drawDashedPolygon } from "./dashes";
export type {
  TextStyle,
  TextRole,
  TextInput,
  TextFormatter,
  ProjectedText,
  TextProjectionOptions,
  TextInvalidation,
} from "./text";
import type { CacheBudget } from "./cache-budget";
export type { CacheBudget } from "./cache-budget";
import {
  createEditor,
  resolveToolDescriptors,
  type ResolveToolDescriptorsOptions,
  type SavePointToken,
  type Tool,
  type ToolDescriptor,
  validate,
} from "@itagan/venue-core";
export type { SavePointToken };
import {
  toVenueDocument,
  VenueError,
  type Kind,
  type Plan,
  type Layout,
} from "@itagan/venue-model";
import { createScene } from "./index";
import {
  createEntityRegistry,
  type EntityRegistry,
  type EntitySpec,
} from "./entity-registry";
export { createEntityRegistry, type EntityRegistry, type EntitySpec };
import type {
  EntityRenderContext,
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerRenderHooks,
  ViewerTheme,
} from "./theme";
export type {
  WorldLayerOptions,
  WorldLayerFrame,
  LayerOptions,
  LayerHandle,
  RegisterLayer,
  ScreenLayerFrame,
  ScreenLayerOptions,
} from "./viewer-layers";
import type { LayerVisibility } from "./viewer-layers";
export type {
  EntityRenderContext,
  LayerVisibility,
  ViewerCameraOptions,
  ViewerGestureOptions,
  ViewerLabels,
  ViewerLodOptions,
  ViewerRenderHooks,
  ViewerTheme,
};
export { readPlan } from "@itagan/venue-model";
export { createScene };
export type { EditorTool, ToolPoint } from "./editor-tools";
export {
  createEditor,
  createInteraction,
  validate,
  numberConflict,
  clone,
  TOOL_DESCRIPTORS,
  resolveToolDescriptors,
  diffPlanChanges,
  reconcilePlanBlocks,
  type Cell,
  type Editor,
  type StateFactory,
  type ToolGroup,
  type ToolDescriptor,
  type ResolveToolDescriptorsOptions,
  type EditorChangeKind,
  type EditorChangeSource,
  type EditorChangeSet,
  type EditorTransaction,
} from "@itagan/venue-core";
export type { Plan, Layout, Tool };

import type { FanSection } from "@itagan/venue-core";
export type { FanSection };
// Document data remains snapshot-based. Only host-owned custom layers expose a container.
export class VenueEditor {
  declare private readonly core: ReturnType<typeof createEditor>;
  declare private readonly scene: ReturnType<typeof createScene>;
  declare private readonly resolvedTools: ToolDescriptor[];
  declare readonly ready: Promise<void>;
  declare private disposed: boolean;
  declare private unsubscribeRegistry?: () => void;

  constructor({
    data,
    container,
    notify,
    blockDefaults,
    defaultBlockNames,
    tools,
    entityRegistry,
    ...options
  }: {
    container: HTMLElement;
    cacheBudget?: CacheBudget;
    maxResolution?: number;
    snapping?: import("@itagan/venue-core").InteractionPort["snapping"];
    data: Plan;
    notify?: (text: string) => void;
    onError?: (error: unknown) => void;
    theme?: ViewerTheme;
    labels?: ViewerLabels;
    formatText?: import("./text").TextFormatter;
    /** 相机缩放范围与滚轮/捏合/平移开关 */
    camera?: ViewerCameraOptions;
    /** LOD 切换阈值 */
    lod?: Omit<
      ViewerLodOptions,
      "seatLabelPolicy" | "hideSeatLabelsDuring" | "deferDetailDuringTransition"
    >;
    /** 手势点击容差配置 */
    gesture?: ViewerGestureOptions;
    /** 编辑器内置图层显隐配置（features / overlays） */
    layers?: LayerVisibility;
    blockDefaults?: import("@itagan/venue-core").EditorOptions["blockDefaults"];
    /** 自定义默认块名前缀，覆盖 `make()` 的中性英文默认名 */
    defaultBlockNames?: Partial<Record<Kind, string>>;
    /** 自定义工具栏裁剪、排序与元数据覆写配置 */
    tools?: ResolveToolDescriptorsOptions;
    /** 声明式实体渲染与能力注册表 */
    entityRegistry?: EntityRegistry;
    /** 与 Viewer 共享绘制钩子。选中、超预算和复杂排使用矢量路径。 */
    renderHooks?: ViewerRenderHooks;
  }) {
    this.disposed = false;
    this.core = createEditor(data, {
      notify,
      blockDefaults,
      defaultBlockNames,
    });
    this.resolvedTools = resolveToolDescriptors(tools);
    if (entityRegistry)
      options.renderHooks = entityRegistry.toRenderHooks(options.renderHooks);
    this.scene = createScene(this.core, options);
    this.registerLayer = this.scene.registerLayer;
    this.ready = this.scene.mount(container).then(() => {
      if (this.disposed) return;
      if (!this.scene.ready.value)
        throw new VenueError("CONFLICT", this.scene.tooltip.value);
      // Reuse appearance invalidation so cached vectors are replaced next frame,
      // never synchronously destroyed inside a host drawing callback.
      this.unsubscribeRegistry = entityRegistry?.subscribe(() =>
        this.scene.setTheme({}),
      );
    });
  }
  on(
    event: "change",
    fn: (change?: import("@itagan/venue-core").EditorChangeSet) => void,
  ): () => void;
  on(
    event: "selectionChange" | "toolChange" | "areaChange",
    fn: () => void,
  ): () => void;
  on(
    event: "change" | "selectionChange" | "toolChange" | "areaChange",
    fn: (change?: import("@itagan/venue-core").EditorChangeSet) => void,
  ) {
    return event === "change"
      ? this.core.on("change", fn)
      : this.core.on(event, fn as () => void);
  }
  get lastChange() {
    return this.core.lastChange;
  }
  beginTransaction(label?: string) {
    this.scene.cancel();
    return this.core.beginTransaction(label);
  }
  /** Cancel a live gesture before changing the lock, as for feature edits. */
  setBlockLocked(blockId: string, value: boolean) {
    this.scene.cancel();
    this.core.execute([{ blockId, op: "lock", value }]);
  }
  isBlockLocked(blockId: string): boolean {
    return this.core.isLocked(blockId);
  }
  selectAll() {
    this.scene.cancel();
    this.core.selectAll();
  }
  setFeature(
    id: string,
    value: Omit<import("@itagan/venue-model").VenueSpatialFeature, "id"> | null,
  ) {
    this.scene.cancel();
    this.core.setFeature(id, value);
  }
  exportDocument() {
    return toVenueDocument(this.core.plan.value);
  }
  exportPlan() {
    return this.core.exportPlan();
  }
  load(plan: Plan) {
    this.scene.cancel();
    this.core.open(plan);
  }
  get selection() {
    return [...this.core.ids.value];
  }
  get stats() {
    return this.core.stats.value;
  }
  get dirty() {
    return this.core.dirty.value;
  }
  captureSavePoint(): SavePointToken {
    return this.core.captureSavePoint();
  }
  markSaved(token?: SavePointToken): boolean {
    return this.core.markSaved(token);
  }
  get tool() {
    return this.core.tool.value;
  }
  get toolDescriptors(): readonly ToolDescriptor[] {
    return structuredClone(this.resolvedTools);
  }
  get toolkit() {
    return this.scene.toolkit;
  }
  pickTarget(event: import("@itagan/venue-core").PointerInput) {
    return this.scene.pickTarget(event);
  }
  declare readonly registerLayer: import("./viewer-layers").RegisterLayer;
  setLayerVisible(id: string, visible: boolean) {
    this.scene.setLayerVisible(id, visible);
  }
  layerOrder() {
    return this.scene.layerOrder();
  }
  projectTextLabels(options?: import("./text").TextProjectionOptions) {
    return this.scene.projectTextLabels(options);
  }
  onTextChange(fn: () => void) {
    return this.scene.onTextChange(fn);
  }
  invalidateText(target?: import("./text").TextInvalidation) {
    this.scene.invalidateText(target);
  }
  /** Update the editor's appearance without modifying the Plan. */
  setTheme(theme: ViewerTheme) {
    this.scene.setTheme(theme);
  }
  textureBudget() {
    return this.scene.textureBudget();
  }
  trimCaches() {
    this.scene.trimCaches();
  }
  get zone() {
    return this.core.band.value;
  }
  validate() {
    return validate(this.core.plan.value);
  }
  setTool(tool: Tool, layout?: Layout) {
    this.scene.cancel();
    if (layout) this.core.layout.value = layout;
    this.core.choose(tool);
  }
  setZone(id: string) {
    if (!this.core.plan.value.bands.some((b) => b.id === id))
      throw new VenueError("INVALID_ARGUMENT", "样式组不存在");
    this.scene.clearHover();
    this.core.band.value = id;
    this.scene.redraw();
  }
  applyZone(id: string) {
    this.setZone(id);
    this.core.applyBand(id);
  }
  setBrush(range: "seat" | "row" | "block") {
    this.core.brush.value = range;
    this.setTool("brush");
  }
  switchArea(index: number) {
    this.scene.cancel();
    this.core.switchArea(index);
  }
  createFanSection(options: FanSection) {
    this.scene.cancel();
    return this.core.createFanSection(options);
  }
  setLayout(layout: Layout) {
    this.core.switchLayout(layout);
  }
  undo() {
    this.scene.cancel();
    this.core.undo();
  }
  redo() {
    this.scene.cancel();
    this.core.redo();
  }
  focusSelection() {
    this.scene.focusSelection();
  }
  get zoom() {
    return this.scene.zoom.value;
  }
  scale(factor: number) {
    if (Number.isFinite(factor) && factor > 0) this.scene.scale(factor);
  }
  fit() {
    this.scene.fit();
  }
  cancel() {
    this.scene.cancel();
    this.scene.clearPolygon();
  }
  destroy() {
    if (this.disposed) return;
    this.disposed = true;
    this.unsubscribeRegistry?.();
    this.unsubscribeRegistry = undefined;
    this.scene.destroy();
    this.core.destroy();
  }
}
