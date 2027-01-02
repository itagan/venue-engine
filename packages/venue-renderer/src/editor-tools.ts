import { resolveEditorShortcut } from "@itagan/venue-interaction";
import { VenueError } from "@itagan/venue-model/viewer";

/** Floor coordinates in metres. No mutable document or DOM event is exposed. */
export interface ToolPoint {
  x: number;
  z: number;
  metersPerPixel?: number;
  pointerId: number;
  pointerType: string;
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}
export interface EditorTool {
  /** Optional world-space control points for the plan editor overlay. */
  handles?(): readonly { x: number; z: number }[] | undefined;
  enter?(): void;
  start?(point: ToolPoint): void;
  move?(point: ToolPoint): void;
  end(point: ToolPoint): void;
  cancel?(): void;
  leave?(): void;
  dispose?(): void;
}

export function createEditorTools(host: {
  onError?(error: unknown): void;
  native(): string;
  project(e: PointerEvent): { x: number; y: number; metersPerPixel?: number };
  redraw?(): void;
  cancel(): void;
  enabled?(): boolean;
}) {
  const events = new AbortController();
  const tools = new Map<string, EditorTool>();
  let canvas: HTMLCanvasElement | undefined,
    selected: string | undefined,
    pointer: number | undefined,
    closed = false;
  const current = () => selected ?? host.native();
  const show = () => {
    if (canvas) canvas.dataset.venueTool = current();
  };
  function cleanup(
    tool: EditorTool | undefined,
    key: "cancel" | "leave" | "dispose",
  ) {
    try {
      tool?.[key]?.();
    } catch (error) {
      try {
        host.onError?.(error);
      } catch {
        /* continue releasing tools */
      }
    }
  }
  function dispatch(
    tool: EditorTool,
    key: "start" | "move" | "end",
    event: PointerEvent,
  ) {
    try {
      tool[key]?.(point(event));
    } catch (error) {
      if (key === "end") cleanup(tool, "cancel");
      else if (pointer === event.pointerId) cancel();
      throw error;
    }
  }
  function cancel() {
    if (pointer === undefined) return;
    const id = pointer;
    pointer = undefined;
    if (canvas?.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    if (selected) cleanup(tools.get(selected), "cancel");
  }
  function change(id?: string) {
    if (closed) return;
    if (id !== undefined && !tools.has(id))
      throw new VenueError("INVALID_ARGUMENT", "未知编辑工具");
    host.cancel();
    cancel();
    const old = selected;
    selected = id;
    show();
    if (old !== id) {
      if (old) cleanup(tools.get(old), "leave");
      if (id) tools.get(id)?.enter?.();
      host.redraw?.();
    }
  }
  function point(e: PointerEvent): ToolPoint {
    const { x, y, metersPerPixel } = host.project(e);
    const { pointerId, pointerType, shiftKey, altKey, ctrlKey, metaKey } = e;
    return {
      x,
      z: y,
      metersPerPixel,
      pointerId,
      pointerType,
      shiftKey,
      altKey,
      ctrlKey,
      metaKey,
    };
  }
  return {
    handles: () => (selected ? tools.get(selected)?.handles?.() : undefined),
    api: {
      get current() {
        return current();
      },
      get busy() {
        return pointer !== undefined;
      },
      register(id: string, tool: EditorTool) {
        if (
          closed ||
          !id.trim() ||
          tools.has(id) ||
          typeof tool?.end !== "function"
        )
          throw new VenueError("INVALID_ARGUMENT", "无效或重复的编辑工具");
        tools.set(id, tool);
        let removed = false;
        return () => {
          if (removed || closed) return;
          removed = true;
          if (selected === id) change();
          tools.delete(id);
          cleanup(tool, "dispose");
        };
      },
      activate(id: string) {
        change(id);
      },
      sync() {
        change();
      },
      cancel() {
        if (!closed) host.cancel();
      },
    },
    attach(surface: HTMLCanvasElement) {
      canvas = surface;
      const config = { capture: true, signal: events.signal };
      window.addEventListener(
        "keydown",
        (event) => {
          if (pointer === undefined) return;
          const command = resolveEditorShortcut(event);
          if (
            command === "cancel" ||
            command === "undo" ||
            command === "redo"
          ) {
            event.preventDefault();
            event.stopPropagation();
            host.cancel();
          }
        },
        config,
      );
      show();
    },
    down(e: PointerEvent) {
      if (!selected || e.button !== 0) return false;
      if (host.enabled?.() !== false && pointer === undefined) {
        pointer = e.pointerId;
        dispatch(tools.get(selected)!, "start", e);
      }
      return true;
    },
    route(e: PointerEvent, end = false) {
      if (pointer === undefined) return !!selected && !end && e.buttons === 0;
      if (pointer !== e.pointerId) return true;
      if (host.enabled?.() === false) cancel();
      else if (selected) {
        if (end) pointer = undefined;
        dispatch(tools.get(selected)!, end ? "end" : "move", e);
      }
      return true;
    },
    get pointer() {
      return pointer;
    },
    cancel,
    destroy() {
      if (closed) return;
      closed = true;
      events.abort();
      cancel();
      if (selected) cleanup(tools.get(selected), "leave");
      selected = undefined;
      canvas = undefined;
      for (const tool of tools.values()) cleanup(tool, "dispose");
      tools.clear();
    },
  };
}
