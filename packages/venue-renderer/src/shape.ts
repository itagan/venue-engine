import type { PointXY } from "@itagan/venue-geometry";

// Structural contract shared by the live editor and the read-only projection.
export type Palette = readonly { id: string; color: string; name?: string }[];
export interface DrawShape {
  geometryLocked?: boolean;
  chunk?: {
    key: symbol;
    bounds: import("@itagan/venue-geometry").SpatialBounds;
    last: boolean;
  };
  b: PointXY & {
    id: string;
    kind: string;
    name: string;
    rotation: number;
    w: number;
    h: number;
    color: string;
    band: string;
    tint?: string;
    opacity?: number;
    polygon?: PointXY[];
    holes?: PointXY[][];
    mirrored?: boolean;
    capacity?: number;
    objectType?: string;
    pickable?: boolean;
    tableShape?: string;
    parts?: { x: number; y: number; w: number; h: number }[];
    fontSize?: number;
    stadiumId?: string;
    layout?: string;
    /** Auto-flip labels 180° when block rotation is upside-down (`cos < 0`). */
    flipLabels?: boolean;
    /** Whether to render per-row auto labels beside `rows` blocks (default true). */
    showRowLabels?: boolean;
    section?: string;
    rows?: number;
    start?: number;
    letters?: boolean;
    ellipse?: object;
    path?: PointXY[];
    boundaryId?: string;
  };
  list: (PointXY & {
    id: string;
    key: string;
    angle: number;
    band: string;
    tint?: string;
    opacity?: number;
    numberPitch?: number;
    disabled?: boolean;
    tags?: readonly string[];
    suppressNumber?: boolean;
    num: number | string;
    autoRow: string;
    rowLabel?: string;
    rowIndex?: number;
    columnIndex: number;
    accessible?: boolean;
    companion?: boolean;
    skipRowLabel?: boolean;
    note?: string | boolean;
  })[];
  w: number;
  h: number;
  cy: number;
  handle?: PointXY;
  pitchScale?: number;
  pitchRevision?: number;
  hasNumbers?: boolean;
  visualRevision?: number;
  joined?: boolean;
}

/** Generic label-orientation predicate (decouples renderers from stadium/fan concepts). */
export function shouldFlipLabels(b: {
  flipLabels?: boolean;
  stadiumId?: string;
  layout?: string;
}) {
  return b.flipLabels ?? !!(b.stadiumId || b.layout === "fan");
}

/** Generic row-label visibility predicate (decouples renderers from stadiumId). */
export function shouldShowRowLabels(b: {
  showRowLabels?: boolean;
  stadiumId?: string;
}) {
  return b.showRowLabels ?? !b.stadiumId;
}
