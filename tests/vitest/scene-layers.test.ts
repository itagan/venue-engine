import { Container } from "pixi.js";
import { expect, it, vi } from "vitest";
import {
  createSceneLayers,
  type WorldLayerFrame,
} from "../../packages/venue-renderer/src/viewer-layers";
const size = { width: 300, height: 200 };
function scene() {
  const stage = new Container(),
    camera = stage.addChild(new Container()),
    hud = stage.addChild(new Container()),
    venue = new Container();
  let units = 0.05;
  const layers = createSceneLayers(
    { venue: [venue] },
    {},
    vi.fn(),
    () => units,
  );
  return {
    stage,
    camera,
    hud,
    venue,
    layers,
    setUnits(n: number) {
      units = n;
    },
  };
}
it("keeps both screen planes ordered across mount and disposal", () => {
  const { stage, camera, hud, venue, layers } = scene();
  const add = layers.api.registerLayer;
  const bg = add("paper", { space: "screen", position: "background" });
  const a = add("a", { space: "screen" });
  const b = add("b", { space: "screen" });
  layers.attach(camera);
  const c = add("c", { space: "screen" });
  const pattern = add("pattern", { before: "grid" });
  expect(stage.children).toEqual([
    bg.container,
    camera,
    a.container,
    b.container,
    c.container,
    hud,
  ]);
  expect(camera.children).toEqual([pattern.container, venue]);
  a.dispose();
  a.invalidate();
  expect(a.container.destroyed).toBe(true);
  expect(stage.children).toEqual([
    bg.container,
    camera,
    b.container,
    c.container,
    hud,
  ]);
  layers.destroy();
  stage.destroy({ children: true });
});
it("retains old conversions, invalidates on unit changes and restores both spaces", () => {
  const { camera, layers, setUnits, stage } = scene();
  const frames: WorldLayerFrame[] = [];
  const screen = vi.fn();
  layers.api.registerLayer("world", { draw: (_, f) => frames.push(f) });
  layers.api.registerLayer("screen", { space: "screen", draw: screen });
  layers.attach(camera);
  layers.draw("a", size);
  setUnits(0.1);
  camera.scale.set(3);
  layers.draw("a", size);
  expect(frames.map((f) => [f.toDraw(1, 0).x, f.worldStrokeWidth(3)])).toEqual([
    [20, 3],
    [10, 1],
  ]);
  expect(screen).toHaveBeenCalledOnce();
  layers.invalidate();
  layers.draw("a", size);
  layers.draw("a", size);
  expect(frames).toHaveLength(3);
  expect(screen).toHaveBeenCalledTimes(2);
  layers.destroy();
  stage.destroy({ children: true });
});
it("retires pending callbacks and unmounted containers", () => {
  const { layers, camera, stage } = scene();
  const draw = vi.fn();
  layers.api.registerLayer("first", { draw: () => second.dispose() });
  const second = layers.api.registerLayer("second", { space: "screen", draw });
  layers.attach(camera);
  layers.draw("a", size);
  expect(draw).not.toHaveBeenCalled();
  layers.destroy();
  stage.destroy({ children: true });
  const pending = scene();
  const handle = pending.layers.api.registerLayer("pending", {
    space: "screen",
  });
  pending.layers.destroy();
  expect(handle.container.destroyed).toBe(true);
  pending.stage.destroy({ children: true });
});
