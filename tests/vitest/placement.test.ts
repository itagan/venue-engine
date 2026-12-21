import { describe, expect, it } from "vitest";
import { numberingPreview } from "../../packages/venue-placement/src/numbering";
import {
  joinTargets,
  standEdge,
} from "../../packages/venue-placement/src/join";
import type { Block } from "../../packages/venue-placement/src/base";

function makeRowBlock(overrides: Partial<Block> = {}): Block {
  return {
    id: "b1",
    kind: "rows",
    name: "A",
    x: 0,
    y: 0,
    z: 0,
    w: 0,
    h: 0,
    height: 1,
    rotation: 0,
    rows: 2,
    cols: 4,
    gap: 20,
    step: 24,
    curve: 0,
    extra: 0,
    aisles: "",
    start: 1,
    first: 1,
    letters: false,
    reverse: false,
    band: "0",
    color: "#008877",
    capacity: 8,
    ...overrides,
  };
}

describe("numberingPreview", () => {
  it("numbers blocks top-to-bottom and supports acrossAisle and serial modes", () => {
    const a = makeRowBlock({ id: "a", name: "A", x: -100, y: 0 });
    const b = makeRowBlock({ id: "b", name: "B", x: 100, y: 0 });

    const seq = numberingPreview([b, a], {
      order: "left-to-right",
      mode: "number",
      start: 1,
      first: 1,
      reverse: false,
    });
    expect(seq).toHaveLength(2);
    expect(seq[0].id).toBe("a");
    expect(seq[0].patch.start).toBe(1);
    expect(seq[1].id).toBe("b");
    expect(seq[1].patch.start).toBe(3);

    const across = numberingPreview([a, b], {
      order: "left-to-right",
      mode: "letter",
      start: 1,
      first: 1,
      reverse: false,
      acrossAisle: true,
      section: "S1",
    });
    expect(across).toHaveLength(2);
    expect(across[0].patch.start).toBe(1);
    expect(across[1].patch.start).toBe(1);
    expect(across[1].patch.first).toBe(5);
    expect(across[0].patch.section).toBe("S1");

    const serial = numberingPreview([a, b], {
      order: "left-to-right",
      mode: "number",
      start: 1,
      first: 1,
      reverse: false,
      serial: true,
    });
    expect(serial).toHaveLength(2);
    expect(serial[0].patch.first).toBe(1);
    expect(serial[1].patch.first).toBe(9);

    // Invalid serial+across combination returns []
    expect(
      numberingPreview([a, b], {
        order: "left-to-right",
        mode: "number",
        start: 1,
        first: 1,
        reverse: false,
        serial: true,
        acrossAisle: true,
      }),
    ).toEqual([]);

    // Invalid start/first returns []
    expect(
      numberingPreview([a], {
        order: "top-to-bottom",
        mode: "number",
        start: 0,
        first: 1,
        reverse: false,
      }),
    ).toEqual([]);
  });
});

describe("standEdge and joinTargets", () => {
  it("computes linear and fan stand edges and snaps nearby free ends", () => {
    const a = makeRowBlock({ id: "a", x: 0, y: 0, cols: 4, gap: 20 });
    const leftEdge = standEdge(a, -1);
    const rightEdge = standEdge(a, 1);
    expect(leftEdge.at.x).toBeLessThan(rightEdge.at.x);

    const b = makeRowBlock({ id: "b", x: 90, y: 0, cols: 4, gap: 20 });
    const snap = joinTargets(b, [a, b]);
    const hit = snap({ x: 85, y: 0 }, 30);
    expect(hit).toBeDefined();
    expect(hit?.name).toBe("A");

    const fan = makeRowBlock({
      id: "fan",
      layout: "fan",
      fanAngle: 90,
      inner: 120,
      rows: 3,
      cols: 6,
    });
    const fanEdge = standEdge(fan, 1);
    expect(Number.isFinite(fanEdge.at.x)).toBe(true);
  });
});
