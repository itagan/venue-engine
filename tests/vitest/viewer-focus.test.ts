import { describe, expect, it, vi } from "vitest";
import { createViewerFocus } from "../../packages/venue-renderer/src/viewer-focus";
import { VenueError } from "../../packages/venue-geometry/src/errors";
import type { Application } from "pixi.js";
import type { CameraContainer } from "../../packages/venue-renderer/src/camera";

function makeHarness(
  overrides: {
    diagnostics?: boolean;
    floor?: string;
    mounted?: boolean;
    closed?: boolean;
    selection?: string[];
  } = {},
) {
  const seats = new Map<
    string,
    { floorId: string; position: { x: number; z: number } }
  >([
    ["s1", { floorId: "f1", position: { x: 2, z: 4 } }],
    ["s2", { floorId: "f1", position: { x: 6, z: 4 } }],
    ["s3", { floorId: "f1", position: { x: 4, z: 10 } }],
    ["s-hidden", { floorId: "f1", position: { x: 100, z: 100 } }],
    ["s-f2", { floorId: "f2", position: { x: 20, z: 30 } }],
  ]);
  const placeOwner = new Map<string, unknown>([
    ["s1", {}],
    ["s2", {}],
    ["s3", {}],
    ["s-f2", {}],
  ]);
  const calls = {
    zoom: [] as [number, boolean][],
    center: [] as [number, number][],
    redraw: 0,
    switchFloor: [] as string[],
  };
  let floor = overrides.floor ?? "f1";
  let selection = overrides.selection ?? [];
  const mounted = overrides.mounted ?? true;
  const closed = overrides.closed ?? false;
  const view = mounted
    ? ({
        scale: { x: 1 },
        setZoom: (s: number, anim: boolean) => calls.zoom.push([s, anim]),
        moveCenter: (cx: number, cy: number) => calls.center.push([cx, cy]),
      } as unknown as CameraContainer)
    : undefined;
  const app = {
    screen: { width: 800, height: 600 },
  } as unknown as Application;
  const focus = createViewerFocus({
    diagnostics: overrides.diagnostics,
    app,
    view: () => view,
    closed: () => closed,
    floor: () => floor,
    metersPerUnit: 0.5,
    redraw: () => {
      calls.redraw++;
    },
    placeOwner,
    entityIndex: new Map(),
    model: {
      get selection() {
        return selection;
      },
      getSeat: (id) => seats.get(id),
      focusSeat: (id) => seats.get(id)!.position,
      switchFloor: (f) => {
        floor = f;
        calls.switchFloor.push(f);
      },
    },
  });
  return {
    focus,
    calls,
    setSelection: (ids: string[]) => {
      selection = ids;
    },
    setFloor: (f: string) => {
      floor = f;
    },
  };
}

describe("viewer-focus focusSeats / focusSelection", () => {
  it("returns false for empty seat iterable without moving the camera", () => {
    const { focus, calls } = makeHarness();
    expect(focus.focusSeats([])).toBe(false);
    expect(focus.focusSeats(new Set())).toBe(false);
    expect(calls.zoom).toEqual([]);
    expect(calls.center).toEqual([]);
    expect(calls.redraw).toBe(0);
  });

  it("ignores unknown, hidden, and other-floor seats", () => {
    const { focus, calls } = makeHarness({ floor: "f1" });
    expect(focus.focusSeats(["missing", "s-hidden", "s-f2"])).toBe(false);
    expect(calls.zoom).toEqual([]);
    expect(calls.redraw).toBe(0);
  });

  it("focuses a single visible seat centered at its world-unit coordinates", () => {
    const { focus, calls } = makeHarness();
    expect(focus.focusSeats(["s1"], { maxZoom: 2 })).toBe(true);
    expect(calls.zoom).toEqual([[2, false]]);
    // x=2, z=4 with metersPerUnit=0.5 => (4, 8)
    expect(calls.center).toEqual([[4, 8]]);
    expect(calls.redraw).toBe(1);
  });

  it("frames the union bounds of multiple seats across rows and skips other floors", () => {
    const { focus, calls } = makeHarness();
    expect(focus.focusSeats(["s1", "s2", "s3", "s-f2", "s-hidden"])).toBe(true);
    // x in [2, 6] => [4, 12], center 8; z in [4, 10] => [8, 20], center 14
    expect(calls.center).toEqual([[8, 14]]);
    expect(calls.zoom[0][0]).toBeGreaterThan(0);
    expect(calls.redraw).toBe(1);
  });

  it("respects bottomInset when framing multiple seats", () => {
    const { focus, calls } = makeHarness();
    expect(focus.focusSeats(["s1", "s2"], { bottomInset: 100 })).toBe(true);
    expect(calls.center[0][0]).toBeCloseTo(8);
    expect(calls.center[0][1]).toBeGreaterThan(8);
  });

  it("delegates focusSelection to model.selection", () => {
    const { focus, calls, setSelection } = makeHarness();
    expect(focus.focusSelection()).toBe(false);
    setSelection(["s1", "s2"]);
    expect(focus.focusSelection()).toBe(true);
    expect(calls.center).toEqual([[8, 8]]);
    expect(calls.redraw).toBe(1);
  });

  it("throws VenueError when matching seats exist but viewer is unmounted or disposed", () => {
    const unmounted = makeHarness({ mounted: false });
    expect(() => unmounted.focus.focusSeats(["s1"])).toThrow(VenueError);
    expect(() => unmounted.focus.focusSeats(["s1"])).toThrow(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
    const disposed = makeHarness({ mounted: false, closed: true });
    expect(() => disposed.focus.focusSeats(["s1"])).toThrow(
      expect.objectContaining({ code: "DISPOSED" }),
    );
    // Empty set still returns false safely even before mount
    expect(unmounted.focus.focusSeats([])).toBe(false);
  });

  it("focusSeats works on a generator/Set iterable and calls redraw once", () => {
    const { focus, calls } = makeHarness();
    const spy = vi.fn(function* () {
      yield "s1";
      yield "s3";
    });
    expect(focus.focusSeats(spy())).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(calls.redraw).toBe(1);
    expect(calls.center).toEqual([[6, 14]]);
  });
});
it("only warns once per diagnostic viewer for known focusSeat mistakes", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const options = { durationMs: 0, targetScale: 8 };
    makeHarness().focus.focusSeat("s1", options);
    const { focus } = makeHarness({ diagnostics: true });
    focus.focusSeat("s1", { minScale: 3 });
    expect(warn).not.toHaveBeenCalled();
    focus.focusSeat("s1", options);
    const second = { durationMs: 0, maxScale: 8 };
    focus.focusSeat("s1", second);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("minScale"));
  } finally {
    warn.mockRestore();
  }
});
