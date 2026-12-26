import { describe, expect, it } from "vitest";
import { bindObjectCanvasEvents } from "../../packages/venue-renderer/src/objects-events";

describe("bindObjectCanvasEvents Escape handling", () => {
  it("calls onEscapeIdle when idle and cancel when a gesture/hold is active", () => {
    const winListeners = new Map<string, (e: unknown) => void>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      addEventListener(type: string, fn: (e: unknown) => void) {
        winListeners.set(type, fn);
      },
    };
    try {
      let cancelCount = 0;
      let idleEscapeCount = 0;
      let activeHold = false;
      const fakeCanvas = {
        addEventListener() {},
      } as unknown as HTMLCanvasElement;
      bindObjectCanvasEvents({
        canvas: fakeCanvas,
        config: {},
        isBusy: () => false,
        getToolsPointer: () => undefined,
        downTool: () => false,
        routeTool: () => false,
        getSession: () => undefined,
        startGesture() {},
        moveGesture() {},
        getPanPointer: () => undefined,
        startPan() {},
        movePan() {},
        getSpace: () => undefined,
        beginSpace: () => false,
        moveSpace() {},
        hasHud: () => false,
        hasHold: () => activeHold,
        getScale: () => 1,
        getZoom: () => 1,
        getViewPos: () => ({ x: 0, y: 0 }),
        setZoomAndPos() {},
        getDraftMeta: () => ({ draftId: "d", revision: 1 }),
        isEnabled: () => true,
        isSnap: () => false,
        point: () => ({ x: 0, y: 0 }),
        endSpace() {},
        select() {},
        onSelect() {},
        onCommit() {},
        cancel() {
          cancelCount++;
        },
        onEscapeIdle() {
          idleEscapeCount++;
        },
        draw() {},
      });

      const keydown = winListeners.get("keydown");
      expect(keydown).toBeDefined();

      keydown!({ key: "Escape" });
      expect(idleEscapeCount).toBe(1);
      expect(cancelCount).toBe(0);

      activeHold = true;
      keydown!({ key: "Escape" });
      expect(cancelCount).toBe(1);
      expect(idleEscapeCount).toBe(1);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
