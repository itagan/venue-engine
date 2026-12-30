import { afterEach, expect, it, vi } from "vitest";
import { createSceneInput } from "../../packages/venue-interaction/src/scene-input";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function setup(externalTap: boolean) {
  vi.useFakeTimers();
  vi.stubGlobal("window", Object.assign(new EventTarget(), { setTimeout }));
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const canvas = Object.assign(new EventTarget(), {
    getAttribute: () => null,
    removeAttribute: vi.fn(),
    clientWidth: 100,
    clientHeight: 100,
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    }),
  });
  const input = createSceneInput(() => {});
  const menu = vi.fn(),
    press = vi.fn();
  input.onInteraction("longPress", press);
  input.onInteraction("contextMenu", menu);
  input.attach(canvas as unknown as HTMLCanvasElement, {
    externalTap,
    pick: () => ({ kind: "seat", id: "a" }),
    navigate: () => undefined,
    activate: vi.fn(),
  });
  const event = (name: string) =>
    Object.assign(new Event(name, { cancelable: true }), {
      button: 0,
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: 1,
      clientY: 1,
    });
  return { input, canvas, event, menu, press };
}
it.each(["pointercancel", "blur", "reset"])(
  "clears long press suppression after %s",
  (reason) => {
    const { input, canvas, event, menu, press } = setup(reason !== "reset");
    canvas.dispatchEvent(event("pointerdown"));
    vi.advanceTimersByTime(501);
    expect(press).toHaveBeenCalledOnce();
    canvas.dispatchEvent(event("contextmenu"));
    expect(menu).not.toHaveBeenCalled();
    if (reason === "reset") input.reset();
    else canvas.dispatchEvent(event(reason));
    const up = event("pointerup");
    canvas.dispatchEvent(up);
    expect(input.consume(up as unknown as PointerEvent)).toBe(false);
    canvas.dispatchEvent(event("contextmenu"));
    expect(menu).toHaveBeenCalledOnce();
    input.destroy();
  },
);

it("preserves only the held pointer release across external picker resets", () => {
  const { input, canvas, event, menu } = setup(true);
  input.onInteraction("longPress", input.reset);
  canvas.dispatchEvent(event("pointerdown"));
  vi.advanceTimersByTime(501);
  input.reset();
  const other = Object.assign(event("pointerup"), { pointerId: 2 });
  canvas.dispatchEvent(other);
  expect(input.consume(other as unknown as PointerEvent)).toBe(false);
  const up = event("pointerup");
  canvas.dispatchEvent(up);
  input.reset();
  expect(input.consume(up as unknown as PointerEvent)).toBe(true);
  canvas.dispatchEvent(event("contextmenu"));
  expect(menu).toHaveBeenCalledOnce();
  canvas.dispatchEvent(event("pointerdown"));
  const next = event("pointerup");
  canvas.dispatchEvent(next);
  expect(input.consume(next as unknown as PointerEvent)).toBe(false);
  expect(input.consume(up as unknown as PointerEvent)).toBe(false);
  input.destroy();
});
