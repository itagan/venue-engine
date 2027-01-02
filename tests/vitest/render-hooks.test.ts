import { describe, expect, it, vi } from "vitest";

vi.mock("pixi.js", () => {
  class MockContainer {
    children: unknown[] = [];
    position = { set: vi.fn() };
    angle = 0;
    addChild<T>(child: T): T {
      this.children.push(child);
      return child;
    }
  }
  class MockGraphics extends MockContainer {
    context = { batchMode: "auto" };
    fillCalls: unknown[] = [];
    strokeCalls: unknown[] = [];
    circleCalls: unknown[] = [];
    moveToCalls: unknown[] = [];
    lineToCalls: unknown[] = [];
    rectCalls: unknown[] = [];
    roundRectCalls: unknown[] = [];
    clear() {
      return this;
    }
    circle(...args: unknown[]) {
      this.circleCalls.push(args);
      return this;
    }
    rect(...args: unknown[]) {
      this.rectCalls.push(args);
      return this;
    }
    roundRect(...args: unknown[]) {
      this.roundRectCalls.push(args);
      return this;
    }
    poly() {
      return this;
    }
    cut() {
      return this;
    }
    moveTo(...args: unknown[]) {
      this.moveToCalls.push(args);
      return this;
    }
    lineTo(...args: unknown[]) {
      this.lineToCalls.push(args);
      return this;
    }
    quadraticCurveTo() {
      return this;
    }
    closePath() {
      return this;
    }
    fill(arg: unknown) {
      this.fillCalls.push(arg);
      return this;
    }
    stroke(arg: unknown) {
      this.strokeCalls.push(arg);
      return this;
    }
  }
  class MockText extends MockContainer {
    anchor = { set: vi.fn() };
    position = { set: vi.fn() };
    scale = { set: vi.fn() };
    width = 0;
    angle = 0;
  }
  return {
    Container: MockContainer,
    Graphics: MockGraphics,
    Text: MockText,
    BitmapText: class extends MockText {},
  };
});

import { BitmapText, Text } from "pixi.js";
import { paintShape } from "../../packages/venue-renderer/src/render";
import { mergeViewerTheme } from "../../packages/venue-renderer/src/theme";
import type { DrawShape } from "../../packages/venue-renderer/src/shape";

function makeCustomShape(kind: string): DrawShape {
  return {
    b: {
      id: "ent-1",
      kind: kind as DrawShape["b"]["kind"],
      name: "",
      x: 0,
      y: 0,
      z: 0,
      w: 100,
      h: 60,
      rotation: 0,
      height: 1,
      color: "#334155",
      band: "default",
      rows: 0,
      cols: 0,
      gap: 1,
      step: 1,
      extra: 0,
      curve: 0,
      rise: 0,
      start: 1,
      letters: false,
      capacity: 0,
    },
    w: 100,
    h: 60,
    cy: 0,
    list: [],
    joined: false,
  } as unknown as DrawShape;
}

describe("renderHooks.drawEntity", () => {
  it("skips default fill when drawEntity returns true for x-* entity", () => {
    const drawEntity = vi.fn(({ graphics, width, height }) => {
      (graphics as { rect: (...a: number[]) => void }).rect(
        -width / 2,
        -height / 2,
        width,
        height,
      );
      return true;
    });
    const group = paintShape(
      makeCustomShape("x-fixture"),
      [{ id: "default", color: "#2563eb" }],
      new Set(),
      false,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { drawEntity },
    );
    expect(drawEntity).toHaveBeenCalledTimes(1);
    expect(group.children[0]).toHaveProperty("rectCalls.length", 1);
    expect(group.children[0]).toHaveProperty("roundRectCalls.length", 0);
  });

  it("falls back to default draw when drawEntity returns false", () => {
    const drawEntity = vi.fn(() => false);
    const group = paintShape(
      makeCustomShape("x-fixture"),
      [{ id: "default", color: "#2563eb" }],
      new Set(),
      false,
      false,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { drawEntity },
    );
    expect(drawEntity).toHaveBeenCalledTimes(1);
    expect(group.children[0]).toHaveProperty("roundRectCalls.length", 1);
  });
});

describe("seat number rendering", () => {
  it("shares short ASCII seat glyphs and bounds fallback text", () => {
    const shape = makeCustomShape("rows");
    shape.list = [
      "12",
      "105",
      "A2",
      "4",
      "2-2",
      "b5",
      "东2",
      "A123456789012",
    ].map((num, i) => ({
      id: String(i),
      key: String(i),
      angle: 0,
      autoRow: "",
      columnIndex: i,
      x: i * 20,
      y: 0,
      num,
      band: "default",
    }));
    const draw = (detail: boolean) =>
      paintShape(shape, [], new Set(["3"]), detail).children.slice(1);
    expect(draw(false)).toHaveLength(0);
    const labels = draw(true);
    expect(labels.map((label) => label.constructor)).toEqual([
      BitmapText,
      BitmapText,
      BitmapText,
      BitmapText,
      BitmapText,
      Text,
      Text,
    ]);
  });
});

describe("caption clearance", () => {
  const ring = (r: number) => [
    { x: -r, y: -r },
    { x: r, y: -r },
    { x: r, y: r },
    { x: -r, y: r },
  ];
  it("keeps a standing title outside the inner and outer strokes", () => {
    const o = makeCustomShape("standing");
    Object.assign(o.b, {
      name: "Ring",
      w: 180,
      h: 180,
      polygon: ring(0.5),
      holes: [ring(0.22)],
    });
    for (const mirrored of [false, true]) {
      o.b.mirrored = mirrored;
      o.b.rotation = mirrored ? 25 : 0;
      const title = paintShape(o, [], new Set(), false).children[1];
      const [x, y] = vi.mocked(title.position.set).mock.calls[0];
      expect(x).toBe(0);
      expect(Math.abs(y!)).toBeGreaterThan(180 * 0.22 + 10);
      expect(Math.abs(y!)).toBeLessThan(80);
    }
    o.b.holes = undefined;
    expect(
      paintShape(o, [], new Set(), false).children[1].position.set,
    ).toHaveBeenCalledWith(0, 0);
  });
  it("falls back to a smaller label or skips it for very narrow strips", () => {
    const o = makeCustomShape("standing");
    Object.assign(o.b, {
      name: "Ring",
      w: 100,
      h: 100,
      polygon: ring(0.5),
      holes: [ring(0.32)],
    });
    expect(paintShape(o, [], new Set(), false).children).toHaveLength(2);
    o.b.holes = [ring(0.49)];
    expect(paintShape(o, [], new Set(), false).children).toHaveLength(1);
  });
  it("lets a host hide just the table name", () => {
    const o = makeCustomShape("table");
    o.b.name = "Table";
    o.b.tableShape = "rect";
    const show = (showTableLabels?: boolean) =>
      paintShape(o, [], new Set(), false, false, undefined, false, undefined, {
        showTableLabels,
      });
    expect(show().children).toHaveLength(2);
    expect(show(false).children).toHaveLength(1);
  });
});

it("batches only small unselected compact runs without hooks", () => {
  const o = makeCustomShape("rows");
  o.chunk = { last: true } as NonNullable<DrawShape["chunk"]>;
  o.b.section = "A";
  const draw = (
    size: number,
    compact = true,
    selected = false,
    hooks?: Parameters<typeof paintShape>[10],
  ) => {
    o.list = Array.from(
      { length: size },
      (_, i) =>
        ({ id: String(i), x: i * 20, y: 0 }) as DrawShape["list"][number],
    );
    return paintShape(
      o,
      [],
      new Set(selected ? ["0"] : []),
      false,
      false,
      undefined,
      false,
      undefined,
      undefined,
      undefined,
      hooks,
      undefined,
      true,
      compact,
    ).children[0];
  };
  expect(draw(16)).toMatchObject({ context: { batchMode: "batch" } });
  for (const g of [
    draw(17),
    draw(13, false),
    draw(13, true, true),
    draw(13, true, false, {}),
  ])
    expect(g).toMatchObject({ context: { batchMode: "auto" } });
});

it("uses the digit atlas for numeric row labels and keeps non-digits as text", () => {
  const shape = makeCustomShape("rows");
  shape.list = [
    {
      id: "1",
      key: "1",
      angle: 0,
      autoRow: "6",
      rowLabel: "7",
      columnIndex: 0,
      x: 0,
      y: 0,
      num: "1",
      band: "default",
    },
  ];
  shape.b.section = "左区";
  const group = paintShape(shape, [], new Set(), false);
  expect(group.children.slice(1).map((c) => c.constructor)).toEqual([
    BitmapText,
    BitmapText,
    Text,
  ]);
});

it("styles a boundary including its holes without exposing the block", () => {
  const shape = makeCustomShape("boundary");
  shape.b.polygon = [
    { x: 0, y: 0 },
    { x: 0.5, y: 0 },
    { x: 0.5, y: 0.5 },
  ];
  shape.b.holes = [
    [
      { x: 0.1, y: 0.05 },
      { x: 0.2, y: 0.05 },
      { x: 0.2, y: 0.1 },
    ],
  ];
  const boundaryStyle = vi.fn(() => ({
    color: "#ff0000",
    strokeColor: "#0088ff",
    strokeAlpha: 0.96,
    strokeWidth: 2.6,
    fillAlpha: 0,
  }));
  const group = paintShape(
    shape,
    [],
    new Set(),
    false,
    false,
    undefined,
    true,
    undefined,
    { boundaryStyle },
  );
  expect(boundaryStyle).toHaveBeenCalledWith("ent-1", undefined, "#334155");
  expect(group.children[0]).toMatchObject({
    fillCalls: [{ color: "#ff0000", alpha: 0 }],
    strokeCalls: Array(2).fill({ color: "#0088ff", alpha: 0.96, width: 2.6 }),
  });
});

describe("seat selection modes (BUG-005)", () => {
  function seatShape(angle = 0) {
    const o = makeCustomShape("rows");
    o.list = [
      {
        id: "s1",
        key: "0-0",
        angle,
        autoRow: "",
        columnIndex: 0,
        x: 0,
        y: 0,
        num: "1",
        band: "default",
      },
    ];
    return o;
  }

  it("keeps default outline expanded at size + 1.2", () => {
    const group = paintShape(seatShape(), [], new Set(["s1"]), false);
    expect(group.children[0]).toMatchObject({
      roundRectCalls: [
        [-7.4, -7.4, 14.8, 14.8, 3.6],
        [-8, -8, 16, 16, 3.6],
      ],
      strokeCalls: [
        { color: "#132c37", width: 2 },
        { color: "#ffffff", width: 2 },
      ],
    });
  });

  it("renders same-size fill mode without underlying body fill and rotates checkmark", () => {
    const merged = mergeViewerTheme(
      {
        seat: {
          shape: "circle",
          size: 16,
          selection: { mode: "fill", fill: "#10b981" },
        },
      },
      { seat: { selection: { iconColor: "#fefefe" } } },
    );
    expect(merged.seat?.selection).toEqual({
      mode: "fill",
      fill: "#10b981",
      iconColor: "#fefefe",
    });
    const rectGroup = paintShape(
      seatShape(90),
      [],
      new Set(["s1"]),
      false,
      false,
      undefined,
      false,
      undefined,
      { seat: { size: 14.8, selection: { mode: "fill", fill: "#10b981" } } },
    );
    // Single fill, no outer stroke, rounded checkmark rotated by 90 deg.
    const g = rectGroup.children[0] as unknown as {
      fillCalls: unknown[];
      strokeCalls: unknown[];
      moveToCalls: [number, number][];
    };
    expect(g.fillCalls).toEqual([{ color: "#10b981", alpha: 1 }]);
    expect(g.strokeCalls).toEqual([
      { color: "#ffffff", width: 2, cap: "round", join: "round" },
    ]);
    // (-3.5, 0.2) rotated +90 deg -> (-0.2, -3.5)
    expect(g.moveToCalls[0][0]).toBeCloseTo(-0.2, 4);
    expect(g.moveToCalls[0][1]).toBeCloseTo(-3.5, 4);

    // drawSelection hook still overrides native fill mode.
    const drawSelection = vi.fn(() => true);
    const hooked = paintShape(
      seatShape(),
      [],
      new Set(["s1"]),
      false,
      false,
      undefined,
      false,
      undefined,
      { seat: { selection: { mode: "fill", fill: "#10b981" } } },
      undefined,
      { drawSelection },
    );
    expect(drawSelection).toHaveBeenCalledTimes(1);
    expect(hooked.children[0]).toMatchObject({ strokeCalls: [] });
  });

  it("renders inset stroke strictly inside seatSize for circle and rounded-rect", () => {
    const circleGroup = paintShape(
      seatShape(),
      [],
      new Set(["s1"]),
      false,
      false,
      undefined,
      false,
      undefined,
      {
        seat: {
          shape: "circle",
          size: 16,
          selection: { mode: "inset", stroke: "#0088ff", strokeWidth: 2 },
        },
      },
    );
    expect(circleGroup.children[0]).toMatchObject({
      // body radius = 8, inset radius = (16 - 2) / 2 = 7 so outer edge stays at 8
      circleCalls: [
        [0, 0, 8],
        [0, 0, 7],
      ],
      strokeCalls: [
        { color: "#0088ff", width: 2 },
        { color: "#ffffff", width: 2, cap: "round", join: "round" },
      ],
    });
  });
});
