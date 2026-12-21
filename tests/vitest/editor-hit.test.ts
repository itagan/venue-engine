import { describe, expect, it } from "vitest";
import { block, geometry } from "@itagan/venue-placement";
import {
  hitTest,
  hoverFeedback,
} from "../../packages/venue-interaction/src/editor-hit";

describe("editor-hit helpers", () => {
  it("hitTest picks a block body when pointer is inside bounds", () => {
    const b = block("stage", "Stage", 0, 0, "band-1", { w: 200, h: 100 });
    const shape = { b, list: [], ...geometry(b) };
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

  it("hitTest prefers rotate handle on selected blocks", () => {
    const b = block("stage", "Stage", 0, 0, "band-1", { w: 200, h: 100 });
    const shape = { b, list: [], ...geometry(b) };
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
    const shape = { b, list: [], ...geometry(b) };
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
