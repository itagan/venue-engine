import { describe, it, expect } from "vitest";
import {
  indexPitch,
  pitchVisible,
  resolvePitch,
} from "../../packages/venue-renderer/src/seat-pitch";
import type { DrawShape } from "../../packages/venue-renderer/src/shape";
import type { VenueSeat } from "@itagan/venue-model";

const pitch = resolvePitch({ showPx: 20, hidePx: 16 })!;
describe("local projected seat pitch", () => {
  it("uses physical neighbours before splitting, never crossing aisles or holes", () => {
    const list = [0, 14, 25, 51, 65].map((x, i) => ({
      x,
      y: 0,
      id: String(i),
      autoRow: "R",
    })) as DrawShape["list"];
    indexPitch(
      [...list].reverse(),
      (id) =>
        ({
          columnIndex: +id === 4 ? 5 : +id,
          aisleBefore: id === "2",
        }) as VenueSeat,
    );
    expect(list.map((s) => s.numberPitch)).toEqual([14, 14, 26, 26, undefined]);
    const shape = { list } as DrawShape;
    const at = (scale: number) => {
      pitchVisible(shape, scale, pitch, 1.65);
      return list.map((s) => !s.suppressNumber);
    };
    expect(at(1)).toEqual([false, false, true, true, false]);
    expect(at(1.5)).toEqual([true, true, true, true, false]);
    expect(at(1.2)).toEqual([true, true, true, true, false]);
    const rev = shape.pitchRevision;
    at(1.2);
    expect(shape.pitchRevision).toBe(rev);
    expect(at(1)).toEqual([false, false, true, true, false]);
    expect(at(1.65)).toEqual([true, true, true, true, true]);
  });
  it("uses chord distance on rotated rows and separates rows", () => {
    const list = [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 12, y: 16 },
      { id: "c", x: 1, y: 1 },
    ] as DrawShape["list"];
    indexPitch(
      list,
      (id) =>
        ({
          rowIndex: id === "c" ? 1 : 0,
          columnIndex: id === "a" ? 0 : 1,
        }) as VenueSeat,
    );
    expect(list.map((s) => s.numberPitch)).toEqual([20, 20, undefined]);
  });
  it("keeps focus labels local to the row and resets history on a new projection", () => {
    const thresholds = resolvePitch({ showPx: 32, hidePx: 28 })!;
    function projection(distance: number) {
      const list = [
        ["0", 0, 0],
        ["2", 0, 50],
        ["3", 40, 50],
        ["1", distance, 0],
      ].map(([id, x, y]) => ({ id, x, y })) as DrawShape["list"];
      indexPitch(
        list,
        (id) => ({ rowIndex: +id >> 1, columnIndex: +id % 2 }) as VenueSeat,
      );
      const shape = { list } as DrawShape;
      return (scale: number) => {
        pitchVisible(shape, scale, thresholds, 1.65);
        return [!list[0].suppressNumber, !list[1].suppressNumber];
      };
    }
    const focus = projection(20);
    expect(focus(1.5)).toEqual([false, true]);
    expect(focus(1.6)).toEqual([true, true]);
    expect(focus(1.5)).toEqual([true, true]);
    expect(projection(20)(1.5)).toEqual([false, true]);
    expect(projection(30)(1.5)).toEqual([true, true]);
    expect(focus(1.39)).toEqual([false, true]);
  });
  it("rejects unusable thresholds", () => {
    for (const v of [
      { showPx: 0 },
      { showPx: NaN },
      { showPx: 5, hidePx: 6 },
      { showPx: 5, hidePx: -1 },
      { showPx: Infinity },
    ])
      expect(() => resolvePitch(v)).toThrow(
        expect.objectContaining({ code: "INVALID_ARGUMENT" }),
      );
  });
});
