import { expect, it, vi } from "vitest";
import {
  layoutText,
  memoText,
  mergeText,
} from "../../packages/venue-renderer/src/text";

it("routes local layout to one sink without a renderer", () => {
  const external = vi.fn(),
    builtin = vi.fn();
  const block = {
    id: "east",
    x: 0,
    y: 0,
    w: 40,
    h: 20,
    kind: "rows",
    rotation: 30,
    mirrored: true,
    color: "blue",
    name: "E",
    band: "A",
  };
  const offset = { x: 3, y: 4 };
  const styles = mergeText(
    { section: { mode: "external", rotation: "screen" } },
    { section: { offset }, autoRow: { mode: "hidden" } },
  );
  offset.x = 100;
  const write = layoutText(
    block,
    "sans-serif",
    false,
    false,
    styles,
    undefined,
    external,
    builtin,
  );
  write("左区", 1, 2, "black", 13, 90, "section");
  write("K", 1, 2, "black", 10, 20, "autoRow");
  expect(builtin).not.toHaveBeenCalled();
  expect(external).toHaveBeenCalledTimes(1);
  expect(external).toHaveBeenCalledWith(
    expect.objectContaining({ x: -2, y: 6, rotationDeg: -30, text: "左区" }),
  );
  write("2", 0, 0, "blue", 8, 13, "seatNumber");
  expect(builtin).toHaveBeenCalledOnce();
  expect(() =>
    mergeText(styles, { section: { fontSize: Infinity } }),
  ).toThrow();
});

it("refreshes only a targeted seat and caches fallback until content changes", () => {
  const report = vi.fn(),
    fn = vi.fn(({ seatId }: { seatId?: string }) => {
      if (seatId === "a") throw Error("fixture");
      return null;
    });
  const format = memoText(fn, report);
  for (let i = 0; i < 2; i++) {
    expect(format("seatNumber", "r", "a", "1")).toBe("1");
    expect(format("seatNumber", "r", "b", "2")).toBe("");
  }
  format.forget("b");
  format("seatNumber", "r", "b", "2");
  expect(fn).toHaveBeenCalledTimes(3);
  expect(report).toHaveBeenCalledOnce();
  expect(format("seatNumber", "r", "a", "A8")).toBe("A8");
  expect(report).toHaveBeenCalledTimes(2);
});
