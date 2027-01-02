import { afterEach, expect, it, vi } from "vitest";
import { Group, Vector3 } from "three";
import {
  mountThreeVenueWith,
  type ThreeVenueInstance,
} from "../../packages/venue-three/src/mount";

vi.mock("three", async (importOriginal) => ({
  ...(await importOriginal<typeof import("three")>()),
  WebGLRenderer: class {
    domElement = Object.assign(new EventTarget(), {
      remove: vi.fn(),
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 100,
        height: 100,
      }),
    });
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    dispose = vi.fn();
    render = vi.fn();
  },
}));
vi.mock("three/addons/controls/OrbitControls.js", () => ({
  OrbitControls: class {
    target = new Vector3();
    update = vi.fn();
    dispose = vi.fn();
    addEventListener = vi.fn();
    removeEventListener = vi.fn();
  },
}));

afterEach(() => vi.unstubAllGlobals());
function setup() {
  const raf = vi.fn(() => 1),
    cancel = vi.fn(),
    disconnect = vi.fn();
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = disconnect;
    },
  );
  const host = {
    appendChild: vi.fn(),
    clientWidth: 100,
    clientHeight: 100,
  } as unknown as HTMLElement;
  const doc = {} as Parameters<typeof mountThreeVenueWith>[2];
  const venue = {
    root: new Group(),
    dispose: vi.fn(),
    patch: vi.fn(),
    pick: vi.fn(),
    focus: vi.fn(),
    resetInput: vi.fn(),
  };
  const factory = vi.fn<() => ThreeVenueInstance>(() => venue);
  const mount = mountThreeVenueWith(factory, host, doc, {
    onPick: vi.fn(),
    input: {},
  });
  const canvas = mount.renderer.domElement;
  const pointer = (type: string, pointerId = 1) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), { pointerId, clientX: 5, clientY: 8 }),
    );
  return {
    mount,
    canvas,
    raf,
    cancel,
    venue,
    disconnect,
    pointer,
    doc,
    factory,
  };
}
it("stops frame requests during context loss, resets input and releases listeners once", () => {
  const { mount, canvas, raf, cancel, venue, disconnect, pointer } = setup();
  pointer("pointerdown");
  const lost = new Event("webglcontextlost", { cancelable: true });
  canvas.dispatchEvent(lost);
  canvas.dispatchEvent(lost);
  expect(lost.defaultPrevented).toBe(true);
  expect(venue.resetInput).toHaveBeenCalledOnce();
  expect(cancel).toHaveBeenCalledOnce();
  mount.patchSeatStates([]);
  mount.redraw();
  expect(venue.patch).toHaveBeenCalledOnce();
  expect(raf).toHaveBeenCalledOnce();
  canvas.dispatchEvent(new Event("webglcontextrestored"));
  expect(raf).toHaveBeenCalledTimes(2);
  pointer("pointerup");
  expect(venue.pick).not.toHaveBeenCalled();
  mount.dispose();
  mount.dispose();
  canvas.dispatchEvent(lost);
  expect(venue.resetInput).toHaveBeenCalledOnce();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(venue.dispose).toHaveBeenCalledOnce();
  expect(mount.renderer.dispose).toHaveBeenCalledOnce();
});
it("discards canceled, mismatched and reset taps and rolls back failed scene binding", () => {
  const { mount, venue, pointer, doc, factory } = setup();
  pointer("pointerdown");
  pointer("pointercancel");
  pointer("pointerup");
  pointer("pointerdown");
  pointer("pointerup", 2);
  pointer("pointerdown");
  mount.resetInput();
  pointer("pointerup");
  expect(venue.pick).not.toHaveBeenCalled();
  const dispose = vi.fn();
  factory.mockReturnValueOnce({
    ...venue,
    root: new Group(),
    dispose,
    bindInput() {
      throw Error("bind");
    },
  });
  expect(() => mount.update(doc)).toThrow("bind");
  expect(dispose).toHaveBeenCalledOnce();
  expect(mount.venue).toBe(venue);
  pointer("pointerdown");
  pointer("pointerup");
  expect(venue.pick).toHaveBeenCalledOnce();
  mount.dispose();
});

it("still releases renderer, controls and canvas after host cleanup fails", () => {
  const { mount, factory, doc, venue } = setup();
  const off = vi.fn(() => {
    throw Error("unsubscribe");
  });
  const dispose = vi.fn(() => {
    throw Error("venue");
  });
  factory.mockReturnValueOnce({
    ...venue,
    root: new Group(),
    bindInput: () => off,
    dispose,
  });
  mount.update(doc);
  expect(() => mount.dispose()).toThrow("unsubscribe");
  mount.dispose();
  for (const fn of [
    off,
    dispose,
    mount.controls.dispose,
    mount.renderer.dispose,
    mount.renderer.domElement.remove,
  ])
    expect(fn).toHaveBeenCalledOnce();
});

it("keeps old adapters usable and delegates to the current venue after update", () => {
  const { mount, doc, venue, factory } = setup();
  expect(mount.labels()).toEqual([]);
  expect(mount.switchFloor("f")).toBe(false);
  const labels = vi.fn(() => [{ id: "z", text: "Z", x: 0, y: 0 }]),
    switchFloor = vi.fn();
  factory.mockReturnValueOnce({
    ...venue,
    root: new Group(),
    labels,
    switchFloor,
  });
  mount.update(doc);
  expect(mount.switchFloor("f")).toBe(true);
  expect(switchFloor).toHaveBeenCalledWith("f");
  expect(mount.labels(5, "feature")).toHaveLength(1);
  expect(labels).toHaveBeenCalledWith(mount.camera, 100, 100, 5, "feature");
  mount.dispose();
  expect(mount.labels()).toEqual([]);
  expect(mount.switchFloor()).toBe(false);
  expect(switchFloor).toHaveBeenCalledOnce();
});
