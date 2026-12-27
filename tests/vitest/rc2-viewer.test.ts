import { expect, it } from "vitest";
import {
  createMarkerStore,
  createSceneInteraction,
} from "../../packages/venue-model/src/markers";
import { block, toVenueDocument } from "@itagan/venue-model";
import { seatInk } from "../../packages/venue-renderer/src/seat-ink";

it("keeps E9 badge off F9 and uses its actual bounds for picking", () => {
  const doc = toVenueDocument({
    version: 1,
    id: "p",
    name: "p",
    metersPerUnit: 1,
    bands: [{ id: "a", name: "A", color: "#abcdef" }],
    areas: [
      {
        id: "f",
        name: "F",
        elevation: 0,
        blocks: [
          block("rows", "B", 100, 100, "a", {
            id: "b",
            rows: 2,
            cols: 2,
            gap: 21,
            step: 24,
          }),
        ],
      },
    ],
  });
  const store = createMarkerStore(doc, (id) =>
    doc.seats.find((s) => s.id === id),
  );
  const ids = ["E8", "E9"];
  store.update(
    ids.map(
      (id, i) =>
        [
          id,
          {
            id,
            label: String(i + 1),
            interactive: true,
            anchor: { kind: "seat", id: doc.seats[i].id },
          },
        ] as const,
    ),
  );
  const view = {
    floorId: "f",
    width: 390,
    height: 844,
    originX: 0,
    originY: 0,
    scale: 1,
  };
  const project = (seatPlacement?: "compact" | "stack") =>
    store.project(view, { seatPlacement }, () => 8);
  const pins = project();
  expect(pins).toHaveLength(2);
  const { x, z } = doc.seats[1].position;
  expect(pins[1]).toMatchObject({ x, y: z, height: 16 });
  expect(project("stack")[1].y).toBe(z + 24);
  expect(project("compact").map((p) => p.height)).toEqual([16, 16]);
  const input = createSceneInteraction(() => {}, store.anchor);
  input.frame(pins);
  expect(input.api.pickMarker(x, z)).toBe("E9");
  expect(input.api.pickMarker(x, z + 24)).toBeUndefined();
  const adjacent = {
    kind: "seat",
    id: doc.seats[3].id,
    entityId: "b",
  } as const;
  expect(input.resolve(x, z + 7, () => adjacent)).toEqual(adjacent);
  expect(
    input.resolve(x, z, () => ({ ...adjacent, id: doc.seats[1].id })),
  ).toMatchObject({ kind: "marker", id: "E9" });
  expect(store.project({ ...view, scale: 2 }, {}, () => 8)[1].y).toBe(
    z * 2 - 24,
  );
});
it("uses contrasting seat ink and respects the theme", () => {
  expect(seatInk("#e2e8f0")).toBe("#0f172a");
  expect(seatInk("#fff")).toBe("#0f172a");
  expect(seatInk("#123")).toBe("white");
  expect(seatInk("#fff", "#123456")).toBe("#123456");
});
