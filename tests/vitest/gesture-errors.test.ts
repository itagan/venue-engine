import { expect, it, vi } from "vitest";
import { createGestures } from "../../packages/venue-interaction/src/gestures";

it.each(["down", "move", "end"] as const)(
  "rolls back a failed %s and accepts the next pointer",
  (stage) => {
    const tools = {
      down: vi.fn(),
      move: vi.fn(),
      end: vi.fn(),
      cancel: vi.fn(),
    };
    tools[stage].mockImplementationOnce(() => {
      throw Error(stage);
    });
    const gestures = createGestures({ camera: vi.fn(), tools });
    const e = {
      button: 0,
      clientX: 0,
      clientY: 0,
      pointerType: stage === "down" ? "mouse" : "touch",
      pointerId: 1,
    };
    expect(() => {
      gestures.begin(e);
      gestures.move({ ...e, clientX: 20 });
      gestures.end(e);
    }).toThrow(stage);
    gestures.end(e);
    expect(tools.cancel).toHaveBeenCalledOnce();
    expect(tools.end).toHaveBeenCalledTimes(stage === "end" ? 1 : 0);
    tools.end.mockClear();
    expect(gestures.begin(e)).toBe(true);
    gestures.end(e);
    expect(tools.end).toHaveBeenCalledOnce();
  },
);
