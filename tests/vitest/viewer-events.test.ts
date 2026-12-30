import { expect, it, vi } from "vitest";
import { createViewerEvents } from "../../packages/venue-renderer/src/viewer-events";

it("bounds pick delivery and keeps reporting when an error listener fails", () => {
  const events = createViewerEvents(new Set(), new Set());
  const seen: string[] = [];
  function pick(id: string) {
    seen.push(id);
    off();
    if (seen.length < 3) off = events.onPick(pick);
  }
  let off = events.onPick(pick);
  events.emitTap({ placeId: "a" });
  events.emitTap({ placeId: "b" });
  expect(seen).toEqual(["a", "b"]);
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const next = vi.fn();
    events.onRenderError(() => {
      throw Error("reporter");
    });
    events.onRenderError(next);
    const error = Error("paint");
    events.emitError(error);
    expect(next).toHaveBeenCalledWith(error);
    expect(log).toHaveBeenCalledOnce();
  } finally {
    log.mockRestore();
  }
});
