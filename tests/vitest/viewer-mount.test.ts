import { expect, it, vi } from "vitest";
import {
  mountViewerCanvas,
  type ViewerMountParams,
} from "../../packages/venue-renderer/src/viewer-mount";

const hooks = vi.hoisted(() => ({
  destroyPointers: vi.fn(),
  destroyCamera: vi.fn(),
  setup: vi.fn(),
}));
vi.mock("../../packages/venue-renderer/src/render-adapter", () => ({
  initPixiAppWithFallback: async () => ({ backend: "webgl" }),
}));
vi.mock("../../packages/venue-renderer/src/camera", () => ({
  CameraContainer: class {},
}));
vi.mock("../../packages/venue-renderer/src/pointers", () => ({
  bindPointers: () => ({ destroy: hooks.destroyPointers }),
}));
vi.mock("../../packages/venue-renderer/src/viewer-camera", () => ({
  bindViewerCamera: () => {
    hooks.setup();
    return { destroy: hooks.destroyCamera };
  },
}));

function fixture() {
  vi.clearAllMocks();
  const app = { canvas: {}, stage: { addChild: vi.fn() }, destroy: vi.fn() };
  const params = {
    app,
    element: { appendChild: vi.fn() },
    marquee: {},
    attachCanvas: vi.fn(),
    attachLayers: vi.fn(),
    isClosed: () => false,
    redraw: vi.fn(),
  } as unknown as ViewerMountParams;
  return { app, params };
}
it("releases the canvas when disposal races backend initialization", async () => {
  const { app, params } = fixture();
  params.isClosed = () => true;
  expect(await mountViewerCanvas(params)).toBeUndefined();
  expect(app.destroy).toHaveBeenCalledOnce();
  expect(params.attachCanvas).not.toHaveBeenCalled();
});
it("detaches pointer handlers when camera initialization fails", async () => {
  const { params } = fixture();
  hooks.setup.mockImplementationOnce(() => {
    throw Error("camera");
  });
  await expect(mountViewerCanvas(params)).rejects.toThrow("camera");
  expect(hooks.destroyPointers).toHaveBeenCalledOnce();
  expect(hooks.destroyCamera).not.toHaveBeenCalled();
});
it("disconnects camera and input when scheduling the initial frame fails", async () => {
  const { params } = fixture();
  params.redraw = () => {
    throw Error("frame");
  };
  await expect(mountViewerCanvas(params)).rejects.toThrow("frame");
  expect(hooks.destroyPointers).toHaveBeenCalledOnce();
  expect(hooks.destroyCamera).toHaveBeenCalledOnce();
});
