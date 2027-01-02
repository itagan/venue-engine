import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { SceneInputOptions } from "@itagan/venue-engine/interaction";
import type {
  SceneTarget,
  SeatVisualState,
  VenueDocumentView,
  VenueMarker,
} from "@itagan/venue-engine/scene";
import { stepCameraTween3D, type Vec3 } from "./camera-tween.js";
import { createRoomShell, type RoomShellOptions } from "./room-shell.js";
import type { Hit, ThreeOptions } from "./index.js";

export type LightingPreset = "neutral" | "light" | "dark";

export interface LightingPalette {
  background: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
}

const LIGHTING_PRESETS: Record<LightingPreset, LightingPalette> = {
  neutral: {
    background: "#f1f5f9",
    hemiSky: "#ffffff",
    hemiGround: "#94a3b8",
    hemiIntensity: 1.2,
    keyColor: "#fffdf8",
    keyIntensity: 1.35,
  },
  light: {
    background: "#f8fafc",
    hemiSky: "#ffffff",
    hemiGround: "#cbd5e1",
    hemiIntensity: 1.35,
    keyColor: "#ffffff",
    keyIntensity: 1.5,
  },
  dark: {
    background: "#0f172a",
    hemiSky: "#94a3b8",
    hemiGround: "#1e293b",
    hemiIntensity: 0.9,
    keyColor: "#e2e8f0",
    keyIntensity: 1.4,
  },
};

export interface MountThreeVenueOptions extends ThreeOptions {
  /** Neutral built-in lighting preset or custom palette. Defaults to `"neutral"`. */
  lighting?: LightingPreset | LightingPalette;
  /** Disable WebGL antialiasing for low-end devices. Defaults to `true`. */
  antialias?: boolean;
  /** Max pixel ratio clamp. Defaults to `2`. */
  maxPixelRatio?: number;
  /** Automatically render room shell when `doc.room` is present. Defaults to `true`. */
  showRoom?: boolean;
  /** Automatically hide room walls between the camera and center. Defaults to `true`. */
  hideNearWall?: boolean;
  /** Optional room shell styling pass-through. */
  roomShell?: RoomShellOptions;
  /** Optional max polar angle on OrbitControls. Defaults to `Math.PI / 2 - 0.03`. */
  maxPolarAngle?: number;
  /** Accessible aria-label applied to the WebGL canvas element. */
  ariaLabel?: string;
  /** Called when the user begins dragging/zooming OrbitControls. */
  onControlsStart?: () => void;
  /** Called when WebGL context is lost so hosts can gracefully fall back to 2D. */
  onContextLost?: (event: Event) => void;
  /** Called when the user clicks a pickable entity or seat. */
  onPick?: (hit: Hit) => void;
  /** Optional scene input binding options (enables keyboard focus & target picking). */
  input?: SceneInputOptions;
  /** Called when keyboard/pointer focus changes on the scene. */
  onFocus?: (payload: { x: number; y: number; target?: SceneTarget }) => void;
  /** Called when a marker, entity, or seat target is activated via scene input. */
  onPickTarget?: (target: SceneTarget) => void;
  /** Called after each rendered frame (useful for syncing DOM marker overlays). */
  onRender?: () => void;
  /** Called if WebGL context creation fails. */
  onError?: (error: unknown) => void;
}

export interface ProjectedThreeMarker {
  readonly id: string;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  readonly background: string;
}

export interface ThreeRendererInfo {
  readonly label: string;
  readonly software: boolean;
}

export interface ThreeVenueInstance {
  labels?: (
    camera: PerspectiveCamera,
    width: number,
    height: number,
    limit?: number,
    kind?: "seat" | "feature",
  ) => { id: string; text: string; x: number; y: number }[];
  switchFloor?: (id?: string) => void;
  readonly root: import("three").Group;
  patch(changes: Iterable<readonly [string, SeatVisualState | null]>): void;
  focus(id: string):
    | {
        center: Vec3;
        radius: number;
      }
    | undefined;
  pick(ndcX: number, ndcY: number, camera: PerspectiveCamera): Hit | undefined;
  patchMarkers?: (
    changes: Iterable<readonly [string, VenueMarker | null]>,
  ) => void;
  resetInput?: () => void;
  bindInput?: (
    canvas: HTMLCanvasElement,
    camera: PerspectiveCamera,
    options?: SceneInputOptions,
  ) => () => void;
  onInteraction?: (
    event: "focus",
    listener: (payload: { x: number; y: number; target?: SceneTarget }) => void,
  ) => () => void;
  onPickTarget?: (listener: (target: SceneTarget) => void) => () => void;
  projectMarkers?: (
    camera: PerspectiveCamera,
    width: number,
    height: number,
    options?: { limit?: number },
  ) => ProjectedThreeMarker[];
  dispose(): void;
}

export interface ThreeFocusBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
}

/**
 * Computes a framed 3D camera position and target for a world-space bounding box.
 */
export function computeBoundsFocus(bounds: ThreeFocusBounds): {
  pos: Vec3;
  target: Vec3;
} {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = ((bounds.minY ?? 0) + (bounds.maxY ?? 0)) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const dx = bounds.maxX - bounds.minX;
  const dy = (bounds.maxY ?? 0) - (bounds.minY ?? 0);
  const dz = bounds.maxZ - bounds.minZ;
  const radius = Math.hypot(dx, dy, dz) / 2;
  const dist = Math.max(radius * 3.2, 4);
  return {
    pos: { x: cx, y: cy + dist * 0.65, z: cz + dist * 0.9 },
    target: { x: cx, y: cy, z: cz },
  };
}

export interface ThreeVenueMount {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly renderer: WebGLRenderer;
  readonly venue: ThreeVenueInstance;
  /** Dedicated host-managed 3D overlay group (e.g. dynamic screens). Removed on `dispose()`. */
  readonly overlayGroup: Group;
  update(doc: VenueDocumentView): void;
  setLighting(preset: LightingPreset | LightingPalette): void;
  setRoomShellOptions(next: RoomShellOptions): void;
  setHideNearWall(enabled: boolean): void;
  setMaxPixelRatio(maxPixelRatio: number): void;
  patchMarkers(changes: Iterable<readonly [string, VenueMarker | null]>): void;
  resetInput(): void;
  /** CSS pixel coordinates relative to the host. Shares the current camera. */
  labels(
    limit?: number,
    kind?: "seat" | "feature",
  ): { id: string; text: string; x: number; y: number }[];
  /** Omit id to show all floors. Returns false after disposal or for unsupported adapters. */
  switchFloor(id?: string): boolean;
  projectMarkers(limit?: number): ProjectedThreeMarker[];
  getRendererInfo(): ThreeRendererInfo;
  patchSeatStates(
    changes: Iterable<readonly [string, SeatVisualState | null]>,
  ): void;
  setCamera(pos: Vec3, target: Vec3, animate?: boolean): void;
  focus(id: string, animate?: boolean): boolean;
  focusBounds(bounds: ThreeFocusBounds, animate?: boolean): boolean;
  fit(animate?: boolean): void;
  redraw(): void;
  dispose(): void;
}

/**
 * Turnkey 3D venue mount helper managing WebGLRenderer, PerspectiveCamera,
 * OrbitControls, neutral lighting presets, room shell, ResizeObserver,
 * on-demand RAF rendering, smooth camera tweening, and full disposal.
 *
 * Low-level `createThreeVenue` remains available for custom render loops.
 */
export function mountThreeVenueWith(
  createVenue: (
    doc: VenueDocumentView,
    opts?: ThreeOptions,
  ) => ThreeVenueInstance,
  host: HTMLElement,
  initialDoc: VenueDocumentView,
  options: MountThreeVenueOptions = {},
): ThreeVenueMount {
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.05, 10000);
  const renderer = new WebGLRenderer({
    antialias: options.antialias ?? true,
  });
  let maxDpr = Math.max(
    1,
    Number.isFinite(options.maxPixelRatio) ? options.maxPixelRatio! : 2,
  );
  let controls: OrbitControls;
  try {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    if (options.ariaLabel)
      renderer.domElement.setAttribute("aria-label", options.ariaLabel);
    host.appendChild(renderer.domElement);
    controls = new OrbitControls(camera, renderer.domElement);
  } catch (error) {
    renderer.dispose();
    renderer.domElement.remove();
    throw error;
  }
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = options.maxPolarAngle ?? Math.PI / 2 - 0.03;

  const hemiLight = new HemisphereLight();
  const keyLight = new DirectionalLight();
  scene.add(hemiLight, keyLight);

  // Camera and shell must follow the last committed room, not later host mutations.
  let room = initialDoc.room && { ...initialDoc.room };
  let roomShell: ReturnType<typeof createRoomShell> | undefined;
  let roomShellOpts: RoomShellOptions | undefined = options.roomShell;
  let roomKey = "";
  let venue: ThreeVenueInstance;
  try {
    venue = createVenue(initialDoc, options);
  } catch (error) {
    controls.dispose();
    renderer.dispose();
    renderer.domElement.remove();
    throw error;
  }
  const overlayGroup = new Group();
  overlayGroup.name = "venue-host-overlay";
  scene.add(venue.root, overlayGroup);

  let frame = 0;
  let disposed = false;
  let lost = false;
  let lastTime = 0;
  let goal: { pos: Vec3; target: Vec3 } | undefined;
  let pointerDown: { id: number; x: number; y: number } | undefined;
  let detachVenueInput: (() => void)[] = [];

  // Host unsubscriptions and disposal may throw. Drain all cleanup actions
  // before propagating the first error to avoid stranding the WebGL context.
  function cleanup(actions: (() => void)[], errors: unknown[] = []) {
    for (const action of actions) {
      try {
        action();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw errors[0];
  }

  function bindVenueInput(candidate = venue) {
    if (!options.input && !options.onFocus && !options.onPickTarget) return;
    if (candidate.bindInput) {
      detachVenueInput.push(
        candidate.bindInput(renderer.domElement, camera, options.input ?? {}),
      );
    }
    if (options.onFocus && candidate.onInteraction) {
      detachVenueInput.push(candidate.onInteraction("focus", options.onFocus));
    }
    if (options.onPickTarget && candidate.onPickTarget) {
      detachVenueInput.push(candidate.onPickTarget(options.onPickTarget));
    }
  }

  function applyLighting(preset: LightingPreset | LightingPalette) {
    const p =
      typeof preset === "string"
        ? (LIGHTING_PRESETS[preset] ?? LIGHTING_PRESETS.neutral)
        : preset;
    scene.background = new Color(p.background);
    hemiLight.color.set(p.hemiSky);
    hemiLight.groundColor.set(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    keyLight.color.set(p.keyColor);
    keyLight.intensity = p.keyIntensity;
  }

  function rebuildRoom(bounds: VenueDocumentView["room"]) {
    const show = (options.showRoom ?? true) && !!bounds;
    const width = bounds?.width ?? 0;
    const depth = bounds?.depth ?? 0;
    const height = bounds?.height ?? 8;
    const nextKey = show ? `${width}:${depth}:${height}` : "none";
    if (nextKey === roomKey) return;
    const replacement = show
      ? createRoomShell(
          { width, depth, height },
          {
            ...roomShellOpts,
            hideNearWall:
              roomShellOpts?.hideNearWall ?? options.hideNearWall ?? true,
          },
        )
      : undefined;
    roomKey = nextKey;
    if (roomShell) {
      scene.remove(roomShell.group);
      roomShell.dispose();
    }
    roomShell = replacement;
    if (roomShell) {
      scene.add(roomShell.group);
      keyLight.position.set(width * 0.6, Math.max(height * 2, 18), depth * 0.8);
    } else {
      keyLight.position.set(20, 30, 20);
    }
  }

  function defaultView(bounds: VenueDocumentView["room"]): {
    pos: Vec3;
    target: Vec3;
  } {
    const width = bounds?.width ?? 24;
    const depth = bounds?.depth ?? 18;
    const span = Math.max(width, depth, 8);
    return {
      pos: { x: width * 0.5, y: span * 0.85, z: depth * 1.45 },
      target: { x: width * 0.5, y: 0, z: depth * 0.5 },
    };
  }

  function setCamera(pos: Vec3, target: Vec3, animate = false) {
    if (disposed) return;
    if (animate) {
      goal = { pos: { ...pos }, target: { ...target } };
      schedule();
      return;
    }
    goal = undefined;
    // Flush any residual OrbitControls damping inertia before jumping to a pose.
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    try {
      controls.update();
    } finally {
      controls.enableDamping = damping;
      camera.position.set(pos.x, pos.y, pos.z);
      controls.target.set(target.x, target.y, target.z);
    }
    controls.update();
    schedule();
  }

  function draw(now = performance.now()) {
    frame = 0;
    if (disposed || lost) return;
    const dt = lastTime ? (now - lastTime) / 1000 : 1 / 60;
    lastTime = now;
    let needsMore = false;
    if (goal) {
      const next = stepCameraTween3D(
        camera.position,
        controls.target,
        goal.pos,
        goal.target,
        dt,
      );
      camera.position.set(next.pos.x, next.pos.y, next.pos.z);
      controls.target.set(next.target.x, next.target.y, next.target.z);
      if (next.done) goal = undefined;
      else needsMore = true;
    }
    controls.update();
    roomShell?.update(camera);
    renderer.render(scene, camera);
    options.onRender?.();
    if (needsMore) schedule();
  }

  function schedule() {
    if (disposed || lost || frame) return;
    frame = requestAnimationFrame(draw);
  }

  function resize() {
    if (disposed) return;
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    schedule();
  }

  function onPointerDown(e: PointerEvent) {
    if (!lost) pointerDown = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }

  function cancelPick() {
    pointerDown = undefined;
  }

  function onPointerUp(e: PointerEvent) {
    const start = pointerDown;
    pointerDown = undefined;
    if (!options.onPick || !start || start.id !== e.pointerId || disposed)
      return;
    const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (moved > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const ndcX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -(((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1);
    const hit = venue.pick(ndcX, ndcY, camera);
    if (hit) options.onPick(hit);
  }

  function onControlChange() {
    schedule();
  }

  function onControlStart() {
    goal = undefined;
    options.onControlsStart?.();
  }

  function onContextLost(e: Event) {
    e.preventDefault();
    if (lost) return;
    lost = true;
    cancelPick();
    goal = undefined;
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    venue.resetInput?.();
    options.onContextLost?.(e);
  }

  function onContextRestored() {
    if (!lost) return;
    lost = false;
    schedule();
  }
  let observer: ResizeObserver | undefined;
  try {
    observer = new ResizeObserver(resize);
    applyLighting(options.lighting ?? "neutral");
    rebuildRoom(room);
    const initView = defaultView(room);
    setCamera(initView.pos, initView.target, false);
    bindVenueInput();

    observer.observe(host);
    controls.addEventListener("start", onControlStart);
    controls.addEventListener("change", onControlChange);
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener(
      "webglcontextrestored",
      onContextRestored,
    );
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointercancel", cancelPick);
    resize();
  } catch (error) {
    dispose();
    throw error;
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    if (frame) cancelAnimationFrame(frame);
    observer?.disconnect();
    renderer.domElement.removeEventListener(
      "webglcontextrestored",
      onContextRestored,
    );
    controls.removeEventListener("start", onControlStart);
    controls.removeEventListener("change", onControlChange);
    renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
    renderer.domElement.removeEventListener("pointerdown", onPointerDown);
    renderer.domElement.removeEventListener("pointerup", onPointerUp);
    renderer.domElement.removeEventListener("pointercancel", cancelPick);
    if (roomShell) scene.remove(roomShell.group);
    scene.remove(venue.root, overlayGroup);
    overlayGroup.clear();
    cleanup([
      ...detachVenueInput.splice(0),
      () => controls.dispose(),
      () => roomShell?.dispose(),
      () => venue.dispose(),
      () => renderer.dispose(),
      () => renderer.domElement.remove(),
    ]);
  }
  return {
    scene,
    camera,
    controls,
    renderer,
    overlayGroup,
    get venue() {
      return venue;
    },
    update(doc) {
      if (disposed) return;
      // Stage resources and subscriptions before retiring the live scene.
      const next = createVenue(doc, options);
      const oldBindings = detachVenueInput;
      detachVenueInput = [];
      try {
        bindVenueInput(next);
        rebuildRoom(doc.room);
      } catch (error) {
        const failed = detachVenueInput;
        detachVenueInput = oldBindings;
        return cleanup([...failed, () => next.dispose()], [error]);
      }
      const old = venue;
      room = doc.room && { ...doc.room };
      cancelPick();
      venue = next;
      scene.add(next.root);
      scene.remove(old.root);
      cleanup([...oldBindings, () => old.dispose(), schedule]);
    },
    setLighting(preset) {
      if (disposed) return;
      applyLighting(preset);
      schedule();
    },
    setRoomShellOptions(next) {
      if (disposed) return;
      roomShellOpts = { ...next };
      roomKey = "";
      rebuildRoom(room);
      schedule();
    },
    setHideNearWall(enabled) {
      if (disposed) return;
      roomShellOpts = { ...roomShellOpts, hideNearWall: enabled };
      roomShell?.setHideNearWall(enabled);
      schedule();
    },
    setMaxPixelRatio(next) {
      if (disposed) return;
      const clamped = Math.max(1, Number.isFinite(next) ? next : 1);
      if (clamped === maxDpr) return;
      maxDpr = clamped;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
      schedule();
    },
    patchMarkers(changes) {
      if (disposed || !venue.patchMarkers) return;
      venue.patchMarkers(changes);
      schedule();
    },
    resetInput() {
      if (disposed) return;
      cancelPick();
      venue.resetInput?.();
    },
    labels(limit = 200, kind) {
      if (disposed || !venue.labels) return [];
      const w = host.clientWidth,
        h = host.clientHeight;
      return w && h ? venue.labels(camera, w, h, limit, kind) : [];
    },
    switchFloor(id) {
      if (disposed || !venue.switchFloor) return false;
      venue.switchFloor(id);
      cancelPick();
      schedule();
      return true;
    },
    projectMarkers(limit = 20) {
      if (disposed || !venue.projectMarkers) return [];
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return [];
      return venue.projectMarkers(camera, w, h, { limit });
    },
    getRendererInfo() {
      if (disposed) return { label: "WebGL (disposed)", software: false };
      try {
        const gl = renderer.getContext();
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        const label = ext
          ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
          : "WebGL";
        return {
          label,
          software: /swiftshader|llvmpipe|software/i.test(label),
        };
      } catch {
        return { label: "WebGL", software: false };
      }
    },
    patchSeatStates(changes) {
      if (disposed) return;
      venue.patch(changes);
      schedule();
    },
    setCamera,
    focus(id, animate = true) {
      if (disposed) return false;
      const target = venue.focus(id);
      if (!target) return false;
      const dist = Math.max(target.radius * 3.2, 4);
      setCamera(
        {
          x: target.center.x,
          y: target.center.y + dist * 0.65,
          z: target.center.z + dist * 0.9,
        },
        target.center,
        animate,
      );
      return true;
    },
    focusBounds(bounds, animate = true) {
      if (
        disposed ||
        ![
          bounds.minX,
          bounds.maxX,
          bounds.minZ,
          bounds.maxZ,
          bounds.minY ?? 0,
          bounds.maxY ?? 0,
        ].every(Number.isFinite)
      )
        return false;
      const pose = computeBoundsFocus(bounds);
      setCamera(pose.pos, pose.target, animate);
      return true;
    },
    fit(animate = true) {
      const v = defaultView(room);
      setCamera(v.pos, v.target, animate);
    },
    redraw: schedule,
    dispose,
  };
}
