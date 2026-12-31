import { applyPlaceVisual } from "../../packages/venue-renderer/src/viewer-visual";
import { describe, expect, it } from "vitest";
import {
  seatFill,
  seatStrike,
} from "../../packages/venue-renderer/src/seat-appearance";

describe("disabled seat appearance", () => {
  const seat = {
    id: "A1",
    key: "0-0",
    x: 0,
    y: 0,
    angle: 0,
    num: 1,
    autoRow: "A",
    columnIndex: 0,
    band: "vip",
    disabled: true,
  };
  const colors = new Map([["vip", "#123456"]]);
  const disabled = "#777777";

  it("resolves the same palette key differently for static and live styles", () => {
    expect(seatFill(seat, colors)).toBe("#123456");
    expect(seatFill({ ...seat, disabled: false }, colors, disabled)).toBe(
      "#123456",
    );
    expect(seatFill(seat, colors, disabled)).toBe(disabled);
    const live = { ...seat };
    expect(applyPlaceVisual(live, seat.band, { colorKey: "vip" })).toBe(true);
    expect(applyPlaceVisual(live, seat.band, { colorKey: "vip" })).toBe(false);
    expect(seatFill(live, colors, disabled)).toBe("#123456");
    expect(seatFill(live, new Map(), disabled)).toBe(disabled);
    expect(seatFill({ ...live, tint: "#ffffff" }, colors, disabled)).toBe(
      "#ffffff",
    );
  });

  it("reverts to the base style and ignores changes to flags alone", () => {
    const target = { ...seat };
    expect(applyPlaceVisual(target, seat.band, { flags: 1 })).toBe(false);
    expect(applyPlaceVisual(target, seat.band, { colorKey: "vip" })).toBe(true);
    expect(applyPlaceVisual(target, seat.band)).toBe(true);
    expect(seatFill(target, colors, disabled)).toBe(disabled);
    expect(
      applyPlaceVisual(target, seat.band, { colorKey: "#abc", alpha: -1 }),
    ).toBe(true);
    expect(target).toMatchObject({ tint: "#abc", opacity: 0 });
    expect(
      applyPlaceVisual(target, seat.band, { color: "#fff", alpha: 2 }),
    ).toBe(true);
    expect(target).toMatchObject({ tint: "#fff", opacity: 1 });
    expect(applyPlaceVisual(target, "#abc")).toBe(true);
    expect(seatFill(target, colors, disabled)).toBe(disabled);
  });

  it.each([0, 45, 90, -30, 360])(
    "rotates the diagonal around the seat at %i degrees",
    (degrees) => {
      const [x1, y1, x2, y2] = seatStrike(12, -7, degrees, 16);
      expect((x1 + x2) / 2).toBeCloseTo(12);
      expect((y1 + y2) / 2).toBeCloseTo(-7);
      const direction = ((degrees - 45) * Math.PI) / 180;
      const length = 16 * 0.54 * Math.SQRT2;
      expect(x2 - x1).toBeCloseTo(length * Math.cos(direction));
      expect(y2 - y1).toBeCloseTo(length * Math.sin(direction));
    },
  );
});
