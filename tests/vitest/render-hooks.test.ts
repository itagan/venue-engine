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
    fillCalls: unknown[] = [];
    strokeCalls: unknown[] = [];
    rectCalls: unknown[] = [];
    roundRectCalls: unknown[] = [];
    clear() {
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
    moveTo() {
      return this;
    }
    lineTo() {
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
  it("shares numeric glyphs on ordinary blocks and keeps text labels intact", () => {
    const shape = makeCustomShape("rows");
    shape.list = ["12", "105", "A2", "4"].map((num, i) => ({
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
      Text,
    ]);
  });
});
