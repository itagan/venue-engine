import type { VenueDocument, VenueEntity } from "@itagan/venue-engine";

/** Illustrative non-seating venue: physical booths over virtual zoning and aisles. */
export function exhibitionFixture(): VenueDocument {
  const entities: VenueEntity[] = Array.from({ length: 12 }, (_, i) => {
    const x = [-13.1, -5.2, 5.2, 13.1][i % 4];
    const z = -8 + Math.floor(i / 4) * 7.8;
    const west = x < 0;
    const code = (west ? "A" : "B") + (Math.floor(i / 4) * 2 + i % 2 + 1);
    return {
      id: "booth-" + code.toLowerCase(),
      floorId: "expo",
      layerId: "booths",
      kind: "object",
      name: code,
      position: { x, y: 0, z },
      width: 5.4,
      depth: 4.2,
      height: 2.6,
      rotation: 0,
      appearance: { color: west ? "#6ba79a" : "#d5aa71", symbol: "box" },
      spatial: { occupiesSpace: true, pickable: true },
      extension: { type: "expo-booth", version: 1, fields: { code } },
    };
  });
  return {
    schemaVersion: 2,
    id: "expo-demo",
    name: "Exhibition hall",
    coordinates: { unit: "m", up: "Y", plane: "XZ", rotation: "clockwise-degrees" },
    presentation: { metersPerUnit: 0.03, palette: [] },
    floors: [{ id: "expo", name: "Exhibition hall", elevation: 0 }],
    room: { width: 38, depth: 27, height: 5, origin: "center" },
    layers: [{ id: "booths", name: "Exhibition booths", floorId: "expo", zIndex: 10, visible: true }],
    features: [
      { id: "zone-a", floorId: "expo", name: "ZONE A", role: "zone", position: { x: -9.1, y: 0, z: -0.2 }, rotation: 0, width: 17.4, depth: 22.7, showLabel: false, style: { fill: "#c9e5da", fillAlpha: 0.48, stroke: "#83b9aa", strokeWidth: 1 } },
      { id: "zone-b", floorId: "expo", name: "ZONE B", role: "zone", position: { x: 9.1, y: 0, z: -0.2 }, rotation: 0, width: 17.4, depth: 22.7, showLabel: false, style: { fill: "#f1dfc0", fillAlpha: 0.6, stroke: "#c7ab7e", strokeWidth: 1 } },
      { id: "main-aisle", floorId: "expo", name: "Main aisle", role: "corridor", position: { x: 0, y: 0, z: 0 }, rotation: 0, width: 3.4, depth: 24, showLabel: false, style: { fill: "#ffffff", fillAlpha: 0.7, stroke: "#789b94", dashed: true, strokeWidth: 1 } },
      { id: "entry", floorId: "expo", name: "ENTRANCE", role: "entrance", position: { x: 0, y: 0, z: 12.6 }, rotation: 0, width: 4.6, depth: 1.2, style: { fill: "#98cbbb", fillAlpha: 0.8, stroke: "#478d79", strokeWidth: 1 } },
      { id: "exit", floorId: "expo", name: "EXIT", role: "exit", position: { x: 0, y: 0, z: -12.6 }, rotation: 0, width: 4.6, depth: 1.2, style: { fill: "#98cbbb", fillAlpha: 0.8, stroke: "#478d79", strokeWidth: 1 } },
    ],
    entities,
    seats: [],
  };
}
