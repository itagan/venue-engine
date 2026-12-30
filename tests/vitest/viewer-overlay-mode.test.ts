import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VenueSeat } from "@itagan/venue-model";

const createdTexts: { text: string }[] = [];
const drawnCircles: { x: number; y: number; r: number }[] = [];

vi.mock("pixi.js", () => {
  class MockContainer {
    children: unknown[] = [];
    eventMode = "auto";
    addChild<T>(child: T): T {
      this.children.push(child);
      return child;
    }
    destroy() {
      this.children = [];
    }
  }
  class MockGraphics extends MockContainer {
    clear() {
      return this;
    }
    circle(x: number, y: number, r: number) {
      drawnCircles.push({ x, y, r });
      return this;
    }
    stroke() {
      return this;
    }
    fill() {
      return this;
    }
  }
  class MockText extends MockContainer {
    anchor = { set: vi.fn() };
    position = { set: vi.fn() };
    text: string;
    constructor(opts?: { text?: string }) {
      super();
      this.text = opts?.text ?? "";
      createdTexts.push(this);
    }
  }
  return {
    Container: MockContainer,
    Graphics: MockGraphics,
    Text: MockText,
  };
});

import { Container } from "pixi.js";
import { createOverlayTiles } from "../../packages/venue-renderer/src/viewer-overlays";
import type { CameraContainer } from "../../packages/venue-renderer/src/camera";

function makeView(scale = 1.5): CameraContainer {
  return {
    x: 0,
    y: 0,
    scale: { x: scale, y: scale },
  } as unknown as CameraContainer;
}

const seat: VenueSeat = {
  id: "s1",
  entityId: "e1",
  rowLabel: "A",
  seatLabel: "1",
  accessible: false,
  companion: false,
  aisleBefore: false,
  floorId: "f1",
  position: { x: 100, y: 0, z: 100 },
  rotation: 0,
};

describe("createOverlayTiles overlayLabelMode rendering", () => {
  beforeEach(() => {
    createdTexts.length = 0;
    drawnCircles.length = 0;
  });

  it("creates Pixi Text nodes by default when scale >= labelMinScale", () => {
    const layer = new Container();
    const tiles = createOverlayTiles(layer, 1, (id) =>
      id === "s1" ? seat : undefined,
    );
    tiles.patch([
      ["s1", { label: "VIP", ringColor: "#2563eb", badgeColor: "#e11d48" }],
    ]);

    tiles.draw(makeView(1.5), "f1", 100, 400, 300, {}, 0.85);
    expect(createdTexts).toHaveLength(1);
    expect(createdTexts[0]?.text).toBe("VIP");
    expect(drawnCircles).toHaveLength(2);
    expect([
      ...tiles.visibleLabels("f1", makeView(1.5), 400, 300),
    ]).toHaveLength(1);
  });

  it("skips Pixi Text creation when drawLabels is false while still drawing ring and badge", () => {
    const layer = new Container();
    const tiles = createOverlayTiles(layer, 1, (id) =>
      id === "s1" ? seat : undefined,
    );
    tiles.patch([
      ["s1", { label: "VIP", ringColor: "#2563eb", badgeColor: "#e11d48" }],
    ]);

    tiles.draw(makeView(2.0), "f1", 100, 400, 300, {}, 0.85, false);
    expect(createdTexts).toHaveLength(0);
    // Ring and badge circles must still be drawn.
    expect(drawnCircles).toHaveLength(2);
    // Logical labels remain available for external projection (projectLabels).
    const labels = [...tiles.visibleLabels("f1", makeView(2.0), 400, 300)];
    expect(labels).toHaveLength(1);
    expect(labels[0]?.[1].label).toBe("VIP");
  });
});

it("detaches icon offsets so patching a reused overlay object invalidates the tile", () => {
  const tiles = createOverlayTiles(new Container(), 1, () => seat);
  const overlay = {
    label: "A",
    icon: { url: "a.png", offset: { x: 1, y: 2 } },
  };
  expect(tiles.patch([["s1", overlay]])).toBe(true);
  overlay.icon.offset.x = 5;
  expect(
    [...tiles.visibleLabels("f1", makeView(), 400, 300)][0][1].icon?.offset?.x,
  ).toBe(1);
  expect(tiles.patch([["s1", overlay]])).toBe(true);
  expect(tiles.patch([["s1", overlay]])).toBe(false);
  expect(tiles.patch([["s1", null]])).toBe(true);
  expect([...tiles.visibleLabels("f1", makeView(), 400, 300)]).toEqual([]);
});
