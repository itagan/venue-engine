import type { PointXY } from "@itagan/venue-geometry";
import type {
  Block,
  FanGrip,
  Kind,
  Layout,
  Seat,
  Shape,
  joinTargets,
  obstacles,
} from "@itagan/venue-placement";
import type { selectionBounds } from "./guides";

export interface InteractionTransaction {
  readonly active: boolean;
  preview(fn: () => void): void;
  commit(): unknown;
  cancel(): void;
}

// The host maps screen coordinates to the venue and implements camera/pointer capture.
export interface PointerInput {
  clientX: number;
  clientY: number;
  button: number;
  pointerId: number;
  shiftKey: boolean;
  altKey: boolean;
}

export interface KeyboardInput {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  preventDefault(): void;
}

export interface InteractionPort {
  /** Alignment and row joining only. Pixel distances are CSS pixels. */
  snapping?: {
    alignPx?: number;
    joinPx?: number;
    joinMaxUnits?: number;
    joinStartPx?: number;
  };
  worldAt: (event: PointerInput) => PointXY;
  screenAt: (x: number, y: number) => PointXY;
  scale: () => number;
  origin: () => PointXY;
  pan: (x: number, y: number) => void;
  capture: (id: number) => void;
  release: () => void;
  hint: (title: string, cursor: string) => void;
  redraw: () => void;
}

export type HitResult = {
  o: Shape;
  seat?: Seat;
  grip?: FanGrip;
  bend?: boolean;
  vertex?: number;
  rotate?: boolean;
  corner?: PointXY;
};

export type GesturePose = {
  b: Block;
  x: number;
  y: number;
  rotation: number;
  w: number;
  h: number;
  rows: number;
  cols: number;
  polygon?: PointXY[];
  holes?: PointXY[][];
  curve: number;
  gap: number;
  fanAngle?: number;
  layout?: Block["layout"];
};

export type GestureBase = {
  from: PointXY;
  to: PointXY;
  tx?: InteractionTransaction;
  screen: PointXY;
  poses: GesturePose[];
  base: string[];
  id: number;
};

export type MeasureGesture = GestureBase & {
  mode: "measure";
  secondPoint?: boolean;
};

export type CreateGesture = GestureBase & { mode: "create"; draft: Block };
export type BendGesture = GestureBase & { mode: "bend"; grip?: FanGrip };
export type VertexGesture = GestureBase & { mode: "vertex"; vertex: number };
export type ResizeGesture = GestureBase & { mode: "resize"; corner: PointXY };

export type MoveGesture = GestureBase & {
  mode: "move";
  last?: PointerInput;
  join?: ReturnType<typeof joinTargets>;
  moving?: ReturnType<typeof selectionBounds>;
  targets?: ReturnType<typeof selectionBounds>[];
  blocked?: ReturnType<typeof obstacles>;
};

export type SeatMoveGesture = GestureBase & {
  mode: "seatMove";
  translateSeats: (dx: number, dy: number, restore?: boolean) => void;
};

export type Gesture =
  | (GestureBase & { mode: "pan" | "box" | "rotate" | "brush" })
  | MeasureGesture
  | CreateGesture
  | BendGesture
  | VertexGesture
  | ResizeGesture
  | MoveGesture
  | SeatMoveGesture;

export type { Kind, Layout };
