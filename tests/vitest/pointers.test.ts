import { afterEach, describe, expect, it, vi } from "vitest";
import { bindPointers } from "../../packages/venue-renderer/src/pointers";
import type { CameraContainer } from "../../packages/venue-renderer/src/camera";

type Listener = (event: Record<string, unknown>) => void;

function createMockTarget() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    style: { touchAction: "" },
    addEventListener(type: string, fn: Listener, options?: { signal?: AbortSignal }) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
      options?.signal?.addEventListener("abort", () => set?.delete(fn), {
        once: true,
      });
    },
    dispatch(type: string, event: Record<string, unknown>) {
      for (const fn of listeners.get(type) ?? []) fn(event);
    },
    hasPointerCapture: () => false,
    setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 400,
      height: 300,
    }),
  };
}

function createMockView(): CameraContainer {
  return {
    scale: { x: 1, y: 1 },
    position: { set: vi.fn() },
    local: (_bounds, x, y) => ({ x, y }),
    toWorld: (x, y) => ({ x, y }),
    setZoom: vi.fn(),
  } as unknown as CameraContainer;
}

function makePointer(
  overrides: Partial<{
    pointerId: number;
    button: number;
    pointerType: string;
    clientX: number;
    clientY: number;
    isTrusted: boolean;
  }> = {},
) {
  return {
    pointerId: 1,
    button: 0,
    pointerType: "mouse",
    clientX: 100,
    clientY: 120,
    isTrusted: false,
    ...overrides,
  };
}

function makeClick(
  overrides: Partial<{
    button: number;
    detail: number;
    clientX: number;
    clientY: number;
    isTrusted: boolean;
  }> = {},
) {
  return {
    button: 0,
    detail: 1,
    clientX: 100,
    clientY: 120,
    isTrusted: false,
    ...overrides,
  };
}

describe("bindPointers", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function setup(tap = vi.fn()) {
    const canvas = createMockTarget();
    const win = createMockTarget();
    vi.stubGlobal("window", win);
    const binding = bindPointers(
      canvas as unknown as HTMLCanvasElement,
      createMockView(),
      vi.fn(),
      { tap },
    );
    return { canvas, win, binding, tap };
  }

  it("defers tap from pointerup until matching click and fires only once", () => {
    const { canvas, binding, tap } = setup();

    canvas.dispatch("pointerdown", makePointer());
    canvas.dispatch("pointerup", makePointer());
    expect(tap).not.toHaveBeenCalled();

    canvas.dispatch("click", makeClick());
    expect(tap).toHaveBeenCalledTimes(1);
    expect(tap).toHaveBeenCalledWith(expect.objectContaining({ clientX: 100, clientY: 120 }));

    canvas.dispatch("click", makeClick());
    expect(tap).toHaveBeenCalledTimes(1);

    binding.destroy();
  });

  it("does not clear pendingTap on lostpointercapture", () => {
    const { canvas, binding, tap } = setup();

    canvas.dispatch("pointerdown", makePointer());
    canvas.dispatch("pointerup", makePointer());
    canvas.dispatch("lostpointercapture", { pointerId: 1 });
    expect(tap).not.toHaveBeenCalled();

    canvas.dispatch("click", makeClick());
    expect(tap).toHaveBeenCalledTimes(1);

    binding.destroy();
  });

  it("ignores non-left click and trusted zero-detail click", () => {
    const { canvas, binding, tap } = setup();

    canvas.dispatch("pointerdown", makePointer());
    canvas.dispatch("pointerup", makePointer());
    canvas.dispatch("click", makeClick({ button: 2 }));
    expect(tap).not.toHaveBeenCalled();

    canvas.dispatch("pointerdown", makePointer());
    canvas.dispatch("pointerup", makePointer());
    canvas.dispatch("click", makeClick({ isTrusted: true, detail: 0 }));
    expect(tap).not.toHaveBeenCalled();

    binding.destroy();
  });

  it("ignores stale click older than 500ms", () => {
    vi.useFakeTimers();
    const { canvas, binding, tap } = setup();

    canvas.dispatch("pointerdown", makePointer());
    canvas.dispatch("pointerup", makePointer());
    vi.advanceTimersByTime(501);
    canvas.dispatch("click", makeClick());
    expect(tap).not.toHaveBeenCalled();

    binding.destroy();
  });

  it("ignores click whose coordinates drift too far from pendingTap", () => {
    const { canvas, binding, tap } = setup();

    canvas.dispatch("pointerdown", makePointer({ clientX: 100, clientY: 120 }));
    canvas.dispatch("pointerup", makePointer({ clientX: 100, clientY: 120 }));
    canvas.dispatch("click", makeClick({ clientX: 130, clientY: 120 }));
    expect(tap).not.toHaveBeenCalled();

    // Pending tap is consumed and cannot be triggered by a later matching click.
    canvas.dispatch("click", makeClick({ clientX: 100, clientY: 120 }));
    expect(tap).not.toHaveBeenCalled();

    binding.destroy();
  });
});
