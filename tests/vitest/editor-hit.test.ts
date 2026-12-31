import { describe, expect, it } from "vitest";
import { block, geometry } from "@itagan/venue-placement";
import {
  hitTest,
  hoverFeedback,
} from "../../packages/venue-interaction/src/editor-hit";

describe("editor-hit helpers", () => {
  it("hitTest picks a block body when pointer is inside bounds", () => {
    const b = block("stage", "Stage", 0, 0, "band-1", { w: 200, h: 100 });
    const shape = geometry(b);
    const found = hitTest(
      { x: 10, y: 5 },
      {
        shapes: [shape],
        chosen: new Set(),
        selected: [],
        ringSelection: false,
        tool: "select",
        scale: 1,
        seatAt: () => undefined,
      },
    );
    expect(found?.o.b.id).toBe(b.id);
    expect(found?.rotate).toBe(false);
  });

  it("passes hits through a rotated, mirrored cutout", () => {
    const square = (r: number) => [
      { x: -r, y: -r },
      { x: r, y: -r },
      { x: r, y: r },
      { x: -r, y: r },
    ];
    const b = block("standing", "Ring", 0, 0, "band-1", {
      w: 200,
      h: 100,
      rotation: 90,
      mirrored: true,
      polygon: square(0.5),
      holes: [square(0.1).map((p) => ({ ...p, x: p.x + 0.25 }))],
    });
    const pick = (y: number) =>
      hitTest(
        { x: 0, y },
        {
          shapes: [geometry(b)],
          chosen: new Set(),
          selected: [],
          ringSelection: false,
          tool: "select",
          scale: 1,
          seatAt: () => undefined,
        },
      );
    expect(pick(-50)).toBeUndefined();
    expect(pick(50)?.o.b.id).toBe(b.id);
  });

  it("hitTest prefers rotate handle on selected blocks", () => {
    const b = block("stage", "Stage", 0, 0, "band-1", { w: 200, h: 100 });
    const shape = geometry(b);
    const found = hitTest(
      { x: 0, y: shape.cy - shape.h / 2 - 19 },
      {
        shapes: [shape],
        chosen: new Set([b.id]),
        selected: [b],
        ringSelection: false,
        tool: "select",
        scale: 1,
        seatAt: () => undefined,
      },
    );
    expect(found?.rotate).toBe(true);
  });

  it("hoverFeedback returns expected cursors for preview, resize, and default", () => {
    expect(
      hoverFeedback(undefined, {
        bands: [],
        tool: "select",
        preview: true,
        space: false,
        seatMove: false,
      }).cursor,
    ).toBe("grab");

    const b = block("stage", "Stage", 0, 0, "band-1");
    const shape = geometry(b);
    expect(
      hoverFeedback(
        { o: shape, corner: { x: 1, y: 1 } },
        {
          bands: [],
          tool: "select",
          preview: false,
          space: false,
          seatMove: false,
        },
      ).cursor,
    ).toBe("nwse-resize");
    expect(
      hoverFeedback(
        { o: shape, corner: { x: -1, y: 1 } },
        {
          bands: [],
          tool: "select",
          preview: false,
          space: false,
          seatMove: false,
        },
      ).cursor,
    ).toBe("nesw-resize");
  });
});
