import { describe, expect, it } from "vitest";
import { createEditor } from "../../packages/venue-core/src/editor";
import { createVisualFeed } from "../../packages/venue-engine/src/session";
import type { Plan } from "@itagan/venue-model";

function makePlan(id = "plan-1", name = "Hall A"): Plan {
  return {
    id,
    name,
    metersPerUnit: 0.025,
    bands: [{ id: "b1", name: "Standard", color: "#0f766e" }],
    areas: [
      {
        id: "a1",
        name: "Main",
        elevation: 0,
        blocks: [
          {
            id: "blk-1",
            kind: "rows",
            layout: "linear",
            name: "R1",
            x: 100,
            y: 100,
            z: 0,
            rotation: 0,
            rows: 2,
            cols: 4,
            extra: 0,
            step: 36,
            gap: 28,
            w: 120,
            h: 80,
            band: "b1",
            color: "#0f766e",
            curve: 0,
            fanAngle: 90,
            seatIds: {},
            overrides: {},
          },
        ],
      },
    ],
  };
}

describe("editor save-point tokens", () => {
  it("tracks async saves accurately and restores clean on undo", () => {
    const ed = createEditor(makePlan());
    expect(ed.dirty.value).toBe(false);

    ed.edit(() => {
      ed.area.value.blocks[0].x = 120;
    });
    expect(ed.dirty.value).toBe(true);
    const token = ed.captureSavePoint();

    // User continues editing while async save is in flight.
    ed.edit(() => {
      ed.area.value.blocks[0].x = 160;
    });
    expect(ed.markSaved(token)).toBe(false);
    expect(ed.dirty.value).toBe(true);

    // Undoing back to the submitted snapshot clears dirty automatically.
    ed.undo();
    expect(ed.dirty.value).toBe(false);
  });

  it("ignores stale save-point tokens from another document", () => {
    const ed = createEditor(makePlan("plan-1"));
    const oldToken = ed.captureSavePoint();

    ed.open(makePlan("plan-2", "Hall B"));
    ed.edit(() => {
      ed.area.value.blocks[0].x = 200;
    });
    expect(ed.markSaved(oldToken)).toBe(false);
    expect(ed.dirty.value).toBe(true);
  });

  it("keeps backward-compatible zero-arg markSaved()", () => {
    const ed = createEditor(makePlan());
    ed.edit(() => {
      ed.area.value.blocks[0].y = 140;
    });
    expect(ed.markSaved()).toBe(true);
    expect(ed.dirty.value).toBe(false);
  });
});

describe("createVisualFeed.reset()", () => {
  it("resets revision and optionally switches scope without recreating feed", () => {
    const applied: string[] = [];
    const feed = createVisualFeed("event-1", {
      setSeatStates: () => applied.push("full"),
      patchSeatStates: () => applied.push("patch"),
    });
    expect(
      feed.push(
        { scope: "event-1", revision: 0, changes: [["s1", { colorKey: "a" }]] },
        true,
      ),
    ).toBe("applied");
    expect(
      feed.push(
        { scope: "event-1", revision: 0, changes: [["s1", { colorKey: "b" }]] },
        false,
      ),
    ).toBe("stale");

    feed.reset("event-2");
    expect(feed.scope).toBe("event-2");
    expect(feed.revision).toBe(-1);
    expect(
      feed.push(
        { scope: "event-2", revision: 0, changes: [["s2", { colorKey: "c" }]] },
        true,
      ),
    ).toBe("applied");
    expect(applied).toEqual(["full", "full"]);
  });
});
