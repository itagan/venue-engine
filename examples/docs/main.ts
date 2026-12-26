import { hall } from "./venue";
import { show } from "./show";
import { cinema } from "./cinema";
import { custom } from "./custom";
import { save } from "./storage";
import { exportLayout, meeting } from "./edit";
import { allocate } from "./allocation";
import { background } from "./async";
import { mountThreeVenue } from "@itagan/venue-three";
import { display, moveSeat } from "./three";
import { vue2 } from "./vue2";
import { vue3 } from "./vue3";
import { react } from "./react";
import { createViewer } from "@itagan/venue-engine/scene";
const host = document.querySelector<HTMLElement>("#host")!;
const result = document.querySelector("output")!;
function check(test: unknown, msg: string) {
  if (!test) throw Error(msg);
}
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
async function run() {
  const { doc } = hall();
  check(doc.seats.length === 6, "排块投影");
  const db = "venue-example-" + crypto.randomUUID();
  try {
    const stored = await save(db, custom(), null);
    check(
      stored?.geometryRevision === 4 &&
        stored.document.groups?.[0].members[0] === "mix",
      "组合恢复",
    );
  } finally {
    indexedDB.deleteDatabase(db);
  }
  check((await allocate()).matches?.length === 1, "查座");
  const assigned = await background(new AbortController().signal);
  check(
    assigned.cost === 3 && assigned.assignments.length === 3,
    "Worker 连座",
  );
  check((await exportLayout(host)).doc.seats.length === 6, "设计器导出");
  const editor = await meeting(host, () => {});
  editor.fit();
  editor.cancel();
  editor.destroy();
  const snapshot = moveSeat();
  const seat = snapshot.document.seats[0];
  const query = createViewer(snapshot.document);
  check(
    Math.abs(query.focusSeat(seat.id).x - doc.seats[0].position.x - 0.5) < 1e-6,
    "三维位置",
  );
  query.destroy();
  const canvas = host.appendChild(document.createElement("canvas"));
  const dispose = display(canvas, snapshot);
  await frame();
  dispose();
  canvas.remove();
  const mounted = mountThreeVenue(host, snapshot.document, {
    validate: (input) => input.id === "invalid" ? ["拒绝替换"] : [],
  });
  const original = mounted.venue;
  let rejected = false;
  try {
    mounted.update({ ...snapshot.document, id: "invalid" });
  } catch {
    rejected = true;
  }
  check(rejected && mounted.venue === original && original.root.parent === mounted.scene, "失败后保留原场景");
  mounted.update(snapshot.document);
  check(mounted.venue !== original && !original.root.parent, "重新挂载");
  mounted.dispose();
  mounted.dispose();
  check(!host.contains(mounted.renderer.domElement), "三维画布已释放");
  const map = await show(host, snapshot.document, "demo/2");
  check(map.viewer.selection.length === 2, "连座");
  map.viewer.focusSeat(seat.id);
  check(
    map.feed.push({ scope: "demo/2", revision: 2, changes: [] }) === "resync",
    "缺修订",
  );
  await frame();
  check(map.viewer.textureBudget().draws > 0, "绘制");
  map.close();
  const cine = await cinema(host);
  check(
    cine.backend === "webgl" || cine.backend === "canvas" || cine.backend === "webgpu",
    "多后端挂载",
  );
  check(cine.railCount > 0, "排号条投影");
  cine.close();
  for (const mount of [vue2, vue3, react]) {
    const stop = mount(host);
    const end = performance.now() + 8000;
    while (!host.querySelector("canvas") && performance.now() < end)
      await frame();
    check(
      host.querySelectorAll("canvas").length === 1,
      "框架挂载 " + mount.name,
    );
    await frame();
    stop();
    await frame();
    check(!host.querySelector("canvas"), "卸载 " + mount.name);
  }
  result.textContent = "通过";
}
run().catch((e) => {
  result.textContent = String(e);
  console.error(e);
});
