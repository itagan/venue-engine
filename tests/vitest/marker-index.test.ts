import { describe, expect, it } from "vitest";
import {
  createMarkerIndex,
  type RecordAtPoint,
} from "../../packages/venue-model/src/marker-index";

function makeRecord(
  id: string,
  floorId: string,
  x: number,
  y: number,
  z: number,
  priority = 0,
  label = id,
): RecordAtPoint {
  return {
    id,
    floorId,
    x,
    y,
    z,
    priority,
    label,
    anchor: { kind: "point", floorId, position: { x, y, z } },
    sequence: 0,
    slot: 0,
  };
}

describe("createMarkerIndex", () => {
  it("orders markers by descending priority and preserves insertion order on ties", () => {
    const idx = createMarkerIndex();
    idx.put("a", makeRecord("a", "f1", 1, 0, 1, 1));
    idx.put("b", makeRecord("b", "f1", 2, 0, 2, 5));
    idx.put("c", makeRecord("c", "f1", 10, 0, 1, 5));
    idx.put("d", makeRecord("d", "f2", 1, 0, 1, 10));

    const results = [
      ...idx.query(
        {
          floorId: "f1",
          originX: 0,
          originY: 0,
          width: 500,
          height: 500,
          scale: 1,
        },
        1,
      ),
    ];
    expect(results.map((r) => r.id)).toEqual(["b", "c", "a"]);

    // Updating label only keeps sequence/slot intact
    idx.put("b", makeRecord("b", "f1", 2, 0, 2, 5, "Updated"));
    expect(idx.get("b")?.label).toBe("Updated");
    const afterLabel = [
      ...idx.query(
        {
          floorId: "f1",
          originX: 0,
          originY: 0,
          width: 500,
          height: 500,
          scale: 1,
        },
        1,
      ),
    ];
    expect(afterLabel.map((r) => r.id)).toEqual(["b", "c", "a"]);

    // Moving to a new cell updates spatial query
    idx.put("a", makeRecord("a", "f1", 40, 0, 40, 1));
    const filtered = [
      ...idx.query(
        {
          floorId: "f1",
          originX: 0,
          originY: 0,
          width: 20,
          height: 20,
          scale: 1,
        },
        1,
      ),
    ];
    expect(filtered.map((r) => r.id)).toEqual(["b", "c"]);

    // Deletion and custom cell test
    idx.put("c", undefined);
    expect(idx.get("c")).toBeUndefined();
    const viaTest = [
      ...idx.query(
        { originX: 0, originY: 0, width: 500, height: 500, scale: 1 },
        1,
        (x, z) => x >= 30 && z >= 30,
      ),
    ];
    expect(viaTest.map((r) => r.id)).toEqual(["a"]);

    idx.clear();
    expect(idx.get("a")).toBeUndefined();
  });
});
