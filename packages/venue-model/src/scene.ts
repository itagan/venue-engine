/** Recursive read view for plain data, including array elements. */
export type ReadView<T> = {
  readonly [K in keyof T]: ExtensionValue extends T[K] ? T[K] : ReadView<T[K]>;
};
export type VenueDocumentView = ReadView<VenueDocument>;
import type { EntityKind } from "./kinds";
export type { EntityKind, BuiltinEntityKind, CustomEntityKind } from "./kinds";
export interface Position3 {
  x: number;
  y: number;
  z: number;
}
export interface VenueSeat {
  id: string;
  entityId: string;
  floorId: string;
  position: Position3;
  rotation: number;
  rowLabel: string;
  seatLabel: string;
  accessible: boolean;
  companion: boolean;
  aisleBefore: boolean;
  styleId?: string;
  autoRow?: string;
  customRowLabel?: boolean;
  columnIndex?: number;
  rowIndex?: number;
  /** Horizontal offset in the entity coordinate system, in metres. */
  localX?: number;
  /** Optional stable anchor key used across parametric rebuilds. */
  anchorId?: string;
  hasNote?: boolean;
  /** Physical seat unavailable for use. Its slot and identity remain present. */
  disabled?: boolean;
  /** Ordered, unique nonblank labels defined by the host. */
  tags?: readonly string[];
}
export interface SpatialPolicy {
  /** Default true for physical objects. Independent of rendering or picking. */
  occupiesSpace?: boolean;
  /** Disallow any solid above/below this footprint on the same floor. */
  reserveFootprint?: boolean;
  /** Disallow other occupying objects from overlapping or covering this footprint. */
  protected?: boolean;
  /** Allow another non-protected occupying object to rest strictly above this object. */
  stackable?: boolean;
  /** Whether the object participates in hit picking (defaults to true). */
  pickable?: boolean;
  /** Default follows occupancy. Only evaluated for explicit sightlines. */
  blocksSight?: boolean;
}
export type ExtensionPrimitive = string | number | boolean;
export type ExtensionValue =
  | ExtensionPrimitive
  | readonly ExtensionValue[]
  | { readonly [key: string]: ExtensionValue };

/** Built-in parametric layout generators supported natively by the SDK. */
export type BuiltinParametricGenerator =
  "rows" | "table" | "fan" | "ellipse" | "stadium";
/** Host-defined parametric generator names using the `x-` namespace. */
export type CustomParametricGenerator = `x-${string}`;
/** Parametric layout generators that may describe an entity's expanded seats. */
export type ParametricGenerator =
  BuiltinParametricGenerator | CustomParametricGenerator;

/**
 * Optional, read-only layout provenance for an entity. `params` use world
 * meters (never drawing units); `seats[]` remains the single source of truth.
 */
export interface ParametricSpec {
  /** Source-only layouts remain viewable but cannot be safely regenerated. */
  sourceOnly?: boolean;
  generator: ParametricGenerator;
  /** Generator algorithm version for future compatible migrations. */
  version: number;
  params: Record<string, ExtensionValue>;
}

export interface VenueEntity {
  spatial?: SpatialPolicy;
  /** Optional parametric layout metadata. Viewers ignore it. */
  parametric?: ParametricSpec;
  extension?: {
    type: string;
    version: number;
    fields: Record<string, ExtensionValue>;
  };
  id: string;
  floorId: string;
  kind: EntityKind;
  name: string;
  section?: string;
  regionId?: string;
  layerId?: string;
  position: Position3;
  rotation: number;
  width: number;
  depth: number;
  height: number;
  outline?: Position3[];
  /** Optional inner cutout rings in world meter coordinates (requires `outline`). */
  holes?: Position3[][];
  styleId?: string;
  capacity?: number;
  rowSpacing?: number;
  appearance?: {
    color: string;
    symbol?: "box" | "panel" | "zone" | "platform";
    tableShape?: string;
    /** 桌面子矩形，中心为物体局部米制坐标。 */
    parts?: {
      id?: string;
      height?: number;
      x: number;
      z: number;
      width: number;
      depth: number;
    }[];
    objectType?: string;
    fontSize?: number;
    mirrored?: boolean;
    fan?: boolean;
    stadium?: boolean;
    joined?: boolean;
    caption?: string;
  };
}
export interface VenueRoomBounds {
  width: number;
  depth: number;
  height?: number;
  origin?: "center" | "northwest-floor";
}
export interface SpatialFeatureStyle {
  fill?: string;
  fillAlpha?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeAlpha?: number;
  dashed?: boolean;
  dashPx?: number;
  gapPx?: number;
}

export interface VenueSpatialFeature {
  /** Simple unclosed polygon in world metres, already rotated like VenueEntity.outline. */
  outline?: Position3[];
  /** Include the name in projected feature labels (default true). */
  showLabel?: boolean;
  style?: SpatialFeatureStyle;
  id: string;
  floorId: string;
  role: "boundary" | "zone" | "obstacle" | "corridor" | "entrance" | "exit";
  name: string;
  position: Position3;
  rotation: number;
  width: number;
  depth: number;
  height?: number;
  locked?: boolean;
  edgeOnly?: boolean;
  wallBound?: boolean;
}
export interface VenueGroup {
  id: string;
  name: string;
  members: string[];
}
export interface VenueLayer {
  id: string;
  name: string;
  floorId?: string;
  visible?: boolean;
  locked?: boolean;
  zIndex?: number;
}
export interface VenueUnderlay {
  floorId: string;
  url: string;
  width: number;
  depth: number;
  position?: Position3;
  rotation?: number;
  opacity?: number;
}
export interface VenueDocument {
  /** Same-floor forest. Member IDs refer to entities or other groups. */
  groups?: VenueGroup[];
  /** Optional rendering/editing layers for visibility, lock and draw order. */
  layers?: VenueLayer[];
  /** Optional calibrated background floorplans/underlays in meters. */
  underlays?: VenueUnderlay[];
  schemaVersion: 1 | 2;
  id: string;
  name: string;
  coordinates: {
    unit: "m";
    up: "Y";
    plane: "XZ";
    rotation: "clockwise-degrees";
  };
  presentation?: {
    metersPerUnit: number;
    palette: { id: string; color: string }[];
  };
  room?: VenueRoomBounds;
  features?: VenueSpatialFeature[];
  floors: { id: string; name: string; elevation: number }[];
  entities: VenueEntity[];
  seats: VenueSeat[];
}
