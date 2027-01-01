import { describe, expect, it } from "vitest";
import type { VenueDocument } from "@itagan/venue-model";
import { createViewer } from "@itagan/venue-model/viewer";
import { projectDocument } from "../../packages/venue-renderer/src/project";
import { createViewerSpace } from "../../packages/venue-renderer/src/viewer-space";

describe("viewer bounds query", () => {
  it.each([500, 10000, 60000])(
    "matches the full document oracle for %i seats",
    (count) => {
      const doc: VenueDocument = {
        schemaVersion: 2,
        id: "p",
        name: "Bounds",
        coordinates: {
          unit: "m",
          up: "Y",
          plane: "XZ",
          rotation: "clockwise-degrees",
        },
        presentation: { metersPerUnit: 0.025, palette: [] },
        floors: [
          { id: "a", name: "A", elevation: 0 },
          { id: "b", name: "B", elevation: 5 },
        ],
        layers: [{ id: "hidden", name: "Hidden", visible: false }],
        entities: [],
        seats: [],
      };
      for (let i = 0; i < count / 100; i++) {
        const floorId = i % 5 ? "a" : "b";
        const x = ((i % 20) - 10) * 8.7;
        const z = Math.floor(i / 20) * 9.1;
        const id = "block-" + i;
        const angle = (i * 13) % 360;
        const rad = (angle * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        const y = floorId === "a" ? 0 : 5;
        doc.entities.push({
          id,
          floorId,
          position: { x, y, z },
          kind: "rows",
          name: id,
          width: 7,
          height: 1,
          depth: 7,
          rotation: angle,
          layerId: i % 7 === 2 ? "hidden" : undefined,
          spatial: { pickable: i % 9 !== 1 },
        });
        for (let seat = 0; seat < 100; seat++) {
          const dx = ((seat % 10) - 4.5) * 0.63;
          const dz = (Math.floor(seat / 10) - 4.5) * 0.72;
          doc.seats.push({
            id: id + "-" + seat,
            entityId: id,
            floorId,
            position: { x: x + dx * c - dz * s, y, z: z + dx * s + dz * c },
            rotation: angle,
            rowLabel: String(Math.floor(seat / 10)),
            seatLabel: String(seat % 10),
            accessible: false,
            companion: false,
            aisleBefore: false,
          });
        }
      }
      if (count === 500) doc.seats.reverse();
      const model = createViewer(doc);
      const projection = projectDocument(doc);
      const space = createViewerSpace(
        doc,
        projection.floors,
        10,
        model,
        {},
        projection.scale,
      );
      expect(space.drawIndices.has("a")).toBe(count >= 10000);
      const entities = new Map(doc.entities.map((e) => [e.id, e]));
      if (count === 500)
        for (const seat of doc.seats) {
          const owner = space.placeOwner.get(seat.id);
          if (entities.get(seat.entityId)?.layerId)
            expect(owner).toBeUndefined();
          else {
            expect(owner?.target.id).toBe(seat.id);
            expect(owner?.draw.b.id).toBe(seat.entityId);
          }
        }
      const rectangles = [
        { minX: -100, maxX: 100, minZ: -15, maxZ: 12 },
        { minX: 6.5, maxX: -21, minZ: 15.7, maxZ: -0.5 },
        { minX: 500, maxX: 900, minZ: 500, maxZ: 900 },
        {
          minX: -Number.MAX_VALUE,
          maxX: Number.MAX_VALUE,
          minZ: -1000,
          maxZ: 1000,
        },
        ...doc.seats
          .filter((_, i) => i % (count / 10 + 1) === 0)
          .map(({ position }) => ({
            minX: position.x,
            maxX: position.x,
            minZ: position.z,
            maxZ: position.z,
          })),
      ];
      for (const bounds of rectangles) {
        for (const floor of doc.floors) {
          for (const pickableOnly of [true, false]) {
            const x0 = Math.min(bounds.minX, bounds.maxX);
            const x1 = Math.max(bounds.minX, bounds.maxX);
            const z0 = Math.min(bounds.minZ, bounds.maxZ);
            const z1 = Math.max(bounds.minZ, bounds.maxZ);
            const expected = doc.seats
              .filter((seat) => {
                const e = entities.get(seat.entityId)!;
                const { x, z } = seat.position;
                return (
                  seat.floorId === floor.id &&
                  e.layerId !== "hidden" &&
                  (!pickableOnly || e.spatial?.pickable !== false) &&
                  x >= x0 &&
                  x <= x1 &&
                  z >= z0 &&
                  z <= z1
                );
              })
              .map((seat) => seat.id);
            const actual = space.querySeatsInRect(
              floor.id,
              bounds,
              pickableOnly,
            );
            expect(actual.sort()).toEqual(expected.sort());
          }
        }
      }
      space.clear();
      model.destroy();
    },
  );
});
