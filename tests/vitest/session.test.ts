import { describe, expect, it } from "vitest";
import { toVenueDocument } from "@itagan/venue-model";
import { block } from "@itagan/venue-placement";
import { sceneSnapshot } from "../../packages/venue-engine/src/session";

describe("sceneSnapshot", () => {
  it("clones and deeply freezes documents without mutating the source", () => {
    const doc = toVenueDocument({
      id: "plan-1",
      name: "Test Hall",
      version: 1,
      metersPerUnit: 0.05,
      bands: [{ id: "b1", name: "Standard", color: "#3b82f6" }],
      areas: [
        {
          id: "a1",
          name: "Main",
          elevation: 0,
          blocks: [
            block("rows", "R1", 0, 0, "b1", { rows: 2, cols: 3 }),
            block("stage", "Stage", 0, -100, "b1", { w: 120, h: 40 }),
          ],
        },
      ],
    });
    const snap = sceneSnapshot(doc, 1);

    expect(snap.geometryRevision).toBe(1);
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.document)).toBe(true);
    expect(Object.isFrozen(snap.document.entities)).toBe(true);
    expect(Object.isFrozen(snap.document.entities[0].position)).toBe(true);
    expect(Object.isFrozen(snap.document.seats)).toBe(true);
    expect(Object.isFrozen(snap.document.seats[0].position)).toBe(true);
    expect(Object.isFrozen(doc)).toBe(false);
    expect(snap.document).not.toBe(doc);
  });
});
