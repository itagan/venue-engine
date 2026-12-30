import { afterEach, expect, it, vi } from "vitest";
import { createViewerPipeline } from "../../packages/venue-renderer/src/viewer-pipeline";

function setup(compact = false) {
  const queued = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    queued.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (frame: number) =>
    queued.delete(frame),
  );
  const document = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", document);
  const canvas = new EventTarget() as HTMLCanvasElement;
  const port = {
    paint: vi.fn<() => boolean | undefined>(() => true),
    afterPaint: vi.fn(),
    viewport: vi.fn(),
    resetInput: vi.fn(),
    rebuild: vi.fn(),
    trim: vi.fn(),
    error: vi.fn(),
  };
  const pipeline = createViewerPipeline(compact, port);
  const frame = () => {
    for (const [frame, callback] of [...queued]) {
      if (queued.delete(frame)) callback(0);
    }
  };
  pipeline.attach(canvas);
  return { pipeline, port, canvas, frame, document };
}

afterEach(() => vi.unstubAllGlobals());

it("reports only the submitted idle frame after motion and any deferred work", () => {
  const { pipeline, port, frame } = setup();
  const listener = vi.fn();
  const stop = pipeline.onSettle(listener);
  frame();
  expect(listener).not.toHaveBeenCalled();
  port.paint.mockReturnValueOnce(false).mockImplementationOnce(() => {
    pipeline.redraw(); // progressive rendering asks for one more frame
    return true;
  });
  pipeline.redraw();
  pipeline.redraw();
  frame();
  expect(listener).not.toHaveBeenCalled();
  pipeline.redraw(); // motion completed
  frame();
  expect(listener).not.toHaveBeenCalled();
  frame();
  frame();
  expect(listener).toHaveBeenCalledTimes(1);
  expect(port.afterPaint.mock.invocationCallOrder.at(-1)).toBeLessThan(
    listener.mock.invocationCallOrder[0],
  );
  port.viewport.mockImplementationOnce(() => pipeline.redraw());
  pipeline.redraw(true);
  frame();
  expect(listener).toHaveBeenCalledTimes(1);
  stop();
  frame();
  expect(listener).toHaveBeenCalledTimes(1);
  pipeline.destroy();
});

it("suppresses aborted, failed and hidden frames until a successful recovery", () => {
  const { pipeline, port, canvas, frame, document } = setup(true);
  const listener = vi.fn();
  pipeline.onSettle(listener);
  port.paint.mockImplementationOnce(() => {
    throw Error("render failed");
  });
  pipeline.redraw();
  frame();
  expect(port.error).toHaveBeenCalledTimes(1);
  expect(listener).not.toHaveBeenCalled();

  pipeline.redraw();
  canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
  frame();
  expect(listener).not.toHaveBeenCalled();
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  frame();
  expect(listener).not.toHaveBeenCalled();
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  frame();
  expect(port.rebuild).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledTimes(1);
  pipeline.redraw();
  pipeline.destroy();
  frame();
  expect(listener).toHaveBeenCalledTimes(1);
});

it("fences subscription edits, errors and disposal during notification", () => {
  const { pipeline, port, frame } = setup();
  const late = vi.fn();
  const cancelled = vi.fn();
  const afterDestroy = vi.fn();
  pipeline.onSettle(() => {
    pipeline.onSettle(late);
    stopCancelled();
    throw Error("listener failed");
  });
  const stopCancelled = pipeline.onSettle(cancelled);
  pipeline.onSettle(() => pipeline.destroy());
  pipeline.onSettle(afterDestroy);
  pipeline.redraw();
  frame();
  expect(port.error).toHaveBeenCalledTimes(1);
  expect(late).not.toHaveBeenCalled();
  expect(cancelled).not.toHaveBeenCalled();
  expect(afterDestroy).not.toHaveBeenCalled();
});

it("reports failed context listeners without skipping later listeners or the restored frame", () => {
  const { pipeline, canvas, port, frame } = setup();
  const notified = vi.fn(),
    late = vi.fn();
  for (const listeners of [pipeline.lost, pipeline.restored]) {
    listeners.add(() => {
      listeners.add(late);
      throw Error("listener");
    });
    listeners.add(notified);
  }
  canvas.dispatchEvent(new Event("webglcontextlost"));
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  frame();
  expect(late).not.toHaveBeenCalled();
  expect(port.error).toHaveBeenCalledTimes(2);
  expect(notified).toHaveBeenCalledTimes(2);
  expect(port.afterPaint).toHaveBeenCalledOnce();
  expect(port.viewport).toHaveBeenCalledOnce();
  pipeline.destroy();
});
