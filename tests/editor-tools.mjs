import assert from "node:assert/strict";
import { createEditorTools } from "../packages/venue-renderer/src/editor-tools.ts";
import { cacheLimits } from "../packages/venue-renderer/src/cache-budget.ts";

const mib = 1024 ** 2;
assert.deepEqual(
  cacheLimits(true, {
    overviewBytes: mib + 1,
    rowBytes: 32 * mib,
    stampBytes: 0,
  }),
  {
    overviewBytes: mib,
    rowBytes: 16 * mib,
    stampBytes: 0,
    releaseInactive: false,
  },
);
assert.equal(cacheLimits(false).rowBytes, 24 * mib);
for (const value of [
  null,
  [],
  { rowBytes: -1 },
  { overviewBytes: 262143 },
  { stampBytes: Infinity },
  { releaseInactive: 1 },
  { bytes: 0 },
])
  assert.throws(() => cacheLimits(true, value), { code: "INVALID_ARGUMENT" });

let enabled = true;
const log = [];
const port = createEditorTools({
  native: () => "select",
  project: () => ({ x: 3, y: -4 }),
  cancel: () => port.cancel(),
  enabled: () => enabled,
});
const kit = port.api;
const tool = {
  enter: () => log.push("enter"),
  start: ({ x, z, shiftKey }) => log.push([x, z, shiftKey]),
  move: () => log.push("move"),
  end: () => log.push("end"),
  cancel: () => log.push("cancel"),
  leave: () => log.push("leave"),
  dispose: () => log.push("dispose"),
};
const e = { pointerId: 2, button: 0, shiftKey: true };
const remove = kit.register("probe", tool);
assert.throws(() => kit.register("probe", tool));
assert.throws(() => kit.activate("unknown"));
kit.activate("probe");
port.down(e);
port.route({ ...e, pointerId: 1 }, true);
assert(kit.busy);
port.route(e);
kit.sync();
port.route(e, true);
assert.equal(kit.current, "select");
kit.activate("probe");
port.down(e);
enabled = false;
port.route(e, true);
port.destroy();
remove();
port.destroy();
assert.deepEqual(log, [
  "enter",
  [3, -4, true],
  "move",
  "cancel",
  "leave",
  "enter",
  [3, -4, true],
  "cancel",
  "leave",
  "dispose",
]);
