import { describe, expect, it, vi } from "vitest";
import { createYielder } from "../../packages/venue-seating/src/yield";

describe("createYielder", () => {
  it("does not yield before sliceMs has elapsed", async () => {
    const spy = vi.spyOn(performance, "now").mockReturnValue(100);
    const pause = createYielder(8);
    spy.mockReturnValue(107);
    expect(await pause()).toBe(false);
    spy.mockRestore();
  });

  it("yields to the event loop once sliceMs has elapsed and resets baseline", async () => {
    let now = 100;
    const spy = vi.spyOn(performance, "now").mockImplementation(() => now);
    const pause = createYielder(8);
    now = 110;
    expect(await pause()).toBe(true);
    // Reset after yielding, so immediately calling again does not yield.
    now = 115;
    expect(await pause()).toBe(false);
    spy.mockRestore();
  });
});
