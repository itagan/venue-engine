import { createViewer, toVenueDocument, type Plan } from "@itagan/venue-engine";
import { block } from "@itagan/venue-engine/layout";
export function hall() {
  const rows = block("rows", "A", 10, 20, "main", { rows: 1, cols: 6 });
  const plan: Plan = {
    version: 1,
    id: "demo",
    name: "示例厅",
    metersPerUnit: 0.03,
    bands: [{ id: "main", name: "标准席", color: "#21877e" }],
    areas: [{ id: "floor", name: "首层", elevation: 0, blocks: [rows] }],
  };
  const doc = toVenueDocument(plan);
  const query = createViewer(doc);
  const id = doc.seats[0].id;
  try {
    const point = query.focusSeat(id);
    return { plan, doc, id, point };
  } finally {
    query.destroy();
  }
}
