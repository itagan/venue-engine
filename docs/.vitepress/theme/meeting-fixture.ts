import { toVenueDocument, type Plan, type VenueDocument } from "@itagan/venue-engine";
import { block } from "@itagan/venue-engine/layout";

/** An illustrative meeting hall, not a surveyed or production floorplan. */
export function meetingFixture(): VenueDocument {
  const tables = Array.from({ length: 8 }, (_, i) =>
    block("table", "T" + (i + 1), [-225, -75, 75, 225][i % 4], 25 + Math.floor(i / 4) * 145, "round", {
      tableShape: "round", w: 76, h: 76, cols: 8, height: 25,
    }),
  );
  const plan: Plan = {
    version: 1,
    id: "meeting-demo",
    name: "Meeting hall",
    metersPerUnit: 0.03,
    bands: [
      { id: "stage", name: "Stage", color: "#314e51" },
      { id: "classroom", name: "Classroom", color: "#6694cd" },
      { id: "round", name: "Round tables", color: "#4b9e88" },
      { id: "guest", name: "Guest tables", color: "#dc9860" },
    ],
    areas: [{ id: "main", name: "Main hall", elevation: 0, blocks: [
      block("stage", "STAGE", 0, -255, "stage", { w: 330, h: 55, height: 18 }),
      block("rows", "CLASSROOM", 0, -135, "classroom", { rows: 3, cols: 12, gap: 22, step: 25, letters: true }),
      block("table", "VIP A", -300, -130, "guest", { tableShape: "rect", w: 92, h: 48, cols: 6, height: 25 }),
      block("table", "VIP B", 300, -130, "guest", { tableShape: "rect", w: 92, h: 48, cols: 6, height: 25 }),
      ...tables,
      block("text", "REGISTRATION", 0, 280, "stage", { w: 220, h: 28 }),
    ] }],
  };
  const doc = toVenueDocument(plan);
  return {
    ...doc,
    room: { width: 25.8, depth: 20.4, height: 4.5, origin: "center" },
    features: [
      { id: "main-aisle", name: "Main aisle", role: "corridor", floorId: "main", position: { x: 0, y: 0, z: 3.0 }, rotation: 0, width: 0.9, depth: 8.2, showLabel: false, style: { fill: "#ffffff", fillAlpha: 0.75, stroke: "#779c92", dashed: true, strokeWidth: 1 } },
      { id: "entry", name: "ENTRANCE", role: "entrance", floorId: "main", position: { x: -10.5, y: 0, z: 8.3 }, rotation: 0, width: 2.5, depth: 1.0, style: { fill: "#acd4c3", fillAlpha: 0.65, stroke: "#4b9e88", strokeWidth: 1 } },
      { id: "exit", name: "EXIT", role: "exit", floorId: "main", position: { x: 10.5, y: 0, z: 8.3 }, rotation: 0, width: 2.5, depth: 1.0, style: { fill: "#acd4c3", fillAlpha: 0.65, stroke: "#4b9e88", strokeWidth: 1 } },
    ],
  };
}
