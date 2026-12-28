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
