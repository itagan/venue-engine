import { block } from "@itagan/venue-engine/layout";
import { defineConfig } from "vite";
import { readFileSync } from "node:fs";
const { version } = JSON.parse(
  readFileSync(
    new URL("../../packages/venue-engine/package.json", import.meta.url),
    "utf8",
  ),
);
// Browser randomUUID requires a secure context. Generate the reusable fixture
// with the actual SDK in Node so a phone can load it over plain LAN HTTP.
const row = block("rows", "看台", 0, 0, "0", {
  id: "b",
  seatNamespace: "s",
  rows: 20,
  cols: 25,
  gap: 20,
  step: 22,
});
export default defineConfig({
  define: {
    __DEVICE_ROW__: JSON.stringify(row),
    "import.meta.env.VITE_SDK_VERSION": JSON.stringify(version),
  },
  build: {
    rollupOptions: {
      input: ["index.html", "workbench.html", "lab.html", "device.html"],
    },
  },
});
