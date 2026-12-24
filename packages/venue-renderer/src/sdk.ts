import type { CacheBudget } from "./cache-budget";
export type { CacheBudget } from "./cache-budget";
import { createEditor, type Tool, validate } from "@itagan/venue-core";
import {
  toVenueDocument,
  VenueError,
  type Plan,
  type Layout,
} from "@itagan/venue-model";
import { createScene } from "./index";
import type {
  EntityRenderContext,
  ViewerLabels,
  ViewerRenderHooks,
  ViewerTheme,
} from "./theme";
export type {
  EntityRenderContext,
  ViewerLabels,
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
  tools,
  names,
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
// This facade deliberately returns snapshots, never reactive state or Pixi nodes.
export class VenueEditor {
  private readonly core;
  private readonly scene;
  readonly ready: Promise<void>;
  private disposed = false;

  constructor(options: {
    container: HTMLElement;
    cacheBudget?: CacheBudget;
    data: Plan;
    notify?: (text: string) => void;
    onError?: (error: unknown) => void;
    theme?: ViewerTheme;
    labels?: ViewerLabels;
    /** 自定义实体绘制钩子，与 Viewer 共享 `ViewerRenderHooks["drawEntity"]` 签名 */
    renderHooks?: Pick<ViewerRenderHooks, "drawEntity">;
  }) {
    this.core = createEditor(options.data, { notify: options.notify });
    this.scene = createScene(this.core, {
      cacheBudget: options.cacheBudget,
      theme: options.theme,
      labels: options.labels,
      renderHooks: options.renderHooks,
      onError: options.onError,
    });
    this.ready = this.scene.mount(options.container).then(() => {
      if (!this.disposed && !this.scene.ready.value)
        throw new VenueError("CONFLICT", this.scene.tooltip.value);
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
  get tool() {
    return this.core.tool.value;
  }
  get toolkit() {
    return this.scene.toolkit;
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
    this.scene.destroy();
    this.core.destroy();
  }
}
