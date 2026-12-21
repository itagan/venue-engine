// Run after building the SDK. Measures CPU projection only, without a WebGL context or DOM.
import assert from "node:assert/strict";
import { PerspectiveCamera } from "three";
import { createThreeVenue } from "@itagan/venue-three";

const position = { x: 0, y: 0, z: 0 };
const base = { floorId: "floor", rotation: 0, position };
const doc = {
  schemaVersion: 2,
  id: "marker-probe",
  name: "Marker probe",
  coordinates: { unit: "m", plane: "XZ", up: "Y", rotation: "clockwise-degrees" },
  floors: [{ id: "floor", name: "Main", elevation: 0 }],
  entities: [{ ...base, id: "rows", name: "Rows", kind: "rows", width: 300, depth: 200, height: 1 }],
  seats: Array.from({ length: 60000 }, (_, i) => ({
    ...base, id: String(i), entityId: "rows",
    position: { x: i % 300 - 150, y: 0, z: Math.floor(i / 300) - 100 },
    rowLabel: String(Math.floor(i / 300)), seatLabel: String(i % 300),
    accessible: false, companion: false, aisleBefore: false,
  })),
};
const scene = createThreeVenue(doc);
const camera = new PerspectiveCamera(45, 16 / 9, 0.1, 1000);
try {
  for (const count of [2, 100, 10000]) {
    const requests = Array.from({ length: count }, (_, i) => ({
      id: String(i), label: "Seat " + i,
      anchor: { kind: "seat", id: String((i * 7919 + 30150) % doc.seats.length) },
    }));
    const start = performance.now();
    scene.setMarkers(requests);
    const setMs = performance.now() - start;
    const samples = [];
    let visible = 0;
    for (let i = 0; i < 110; i++) {
      camera.position.set(i / 2, 150, 130);
      camera.lookAt(0, 0, 0);
      const t = performance.now();
      const pins = scene.projectMarkers(camera, 1280, 720, { limit: 100 });
      if (i >= 10) samples.push(performance.now() - t);
      assert.ok(pins.length > 0 && pins.length <= 100);
      visible = pins.length;
    }
    const p95 = samples.sort((a, b) => a - b)[94];
    console.log({ count, visible, setMs: +setMs.toFixed(3), p95: +p95.toFixed(3) });
  }
} finally {
  scene.dispose();
}
