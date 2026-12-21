import type { Block } from "@itagan/venue-engine/layout";
import type { SpatialPolicy } from "@itagan/venue-engine/space";
import type { Position3, VenueEntity } from "@itagan/venue-engine/scene";

export interface PresetOptions {
  /** Host-supplied business display name (no hardcoded SDK default). */
  name: string;
  x?: number;
  y?: number;
  band?: string;
  rotation?: number;
  spatial?: SpatialPolicy;
}

export interface RowBlockOptions extends PresetOptions {
  rows: number;
  cols: number;
  layout?: "linear" | "arc" | "fan" | "ellipse";
  curve?: number;
  fanAngle?: number;
  gap?: number;
  step?: number;
}

export interface RoundTableOptions extends PresetOptions {
  diameter?: number;
  seats?: number;
}

export interface RectTableOptions extends PresetOptions {
  width: number;
  depth: number;
  seats?: number;
}

export interface StandingZoneOptions extends PresetOptions {
  width: number;
  depth: number;
  capacity: number;
}

export interface StageOptions extends PresetOptions {
  width: number;
  depth: number;
}

export interface PresetEntity<
  T extends Record<string, unknown> = Record<string, unknown>,
> {
  block: T;
  spatial: SpatialPolicy;
}

/** Create a row-seating block preset with host-supplied display name. */
export function createRowBlock(
  options: RowBlockOptions,
): PresetEntity<Partial<Block>> {
  const layout = options.layout ?? "linear";
  return {
    block: {
      kind: "rows",
      name: options.name,
      x: options.x ?? 0,
      y: options.y ?? 0,
      band: options.band ?? "0",
      rotation: options.rotation ?? 0,
      rows: options.rows,
      cols: options.cols,
      layout,
      curve: options.curve ?? (layout === "arc" ? 24 : 0),
      fanAngle: layout === "fan" ? (options.fanAngle ?? 90) : undefined,
      gap: options.gap ?? 18,
      step: options.step ?? 22,
    },
    spatial: options.spatial ?? {
      occupiesSpace: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

/** Create a circular table preset with host-supplied display name. */
export function createRoundTable(
  options: RoundTableOptions,
): PresetEntity<Partial<Block>> {
  const size = options.diameter ?? 56;
  return {
    block: {
      kind: "table",
      name: options.name,
      x: options.x ?? 0,
      y: options.y ?? 0,
      band: options.band ?? "0",
      rotation: options.rotation ?? 0,
      w: size,
      h: size,
      tableShape: "circle",
      capacity: options.seats ?? 10,
    },
    spatial: options.spatial ?? {
      occupiesSpace: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

/** Create a rectangular table preset with host-supplied display name. */
export function createRectTable(
  options: RectTableOptions,
): PresetEntity<Partial<Block>> {
  return {
    block: {
      kind: "table",
      name: options.name,
      x: options.x ?? 0,
      y: options.y ?? 0,
      band: options.band ?? "0",
      rotation: options.rotation ?? 0,
      w: options.width,
      h: options.depth,
      tableShape: "rect",
      capacity: options.seats ?? 8,
    },
    spatial: options.spatial ?? {
      occupiesSpace: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

/** Create a standing zone preset reserving its footprint by default. */
export function createStandingZone(
  options: StandingZoneOptions,
): PresetEntity<Partial<Block>> {
  return {
    block: {
      kind: "standing",
      name: options.name,
      x: options.x ?? 0,
      y: options.y ?? 0,
      band: options.band ?? "0",
      rotation: options.rotation ?? 0,
      w: options.width,
      h: options.depth,
      capacity: options.capacity,
    },
    spatial: options.spatial ?? {
      occupiesSpace: false,
      reserveFootprint: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

/** Create a stage/platform preset marked as protected from overlap by default. */
export function createStage(
  options: StageOptions,
): PresetEntity<Partial<Block>> {
  return {
    block: {
      kind: "stage",
      name: options.name,
      x: options.x ?? 0,
      y: options.y ?? 0,
      band: options.band ?? "0",
      rotation: options.rotation ?? 0,
      w: options.width,
      h: options.depth,
    },
    spatial: options.spatial ?? {
      occupiesSpace: true,
      protected: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

export interface EntityPresetOptions {
  id: string;
  floorId: string;
  /** Host-supplied business display name (no hardcoded SDK default). */
  name: string;
  position?: Position3;
  rotation?: number;
  styleId?: string;
  color?: string;
  spatial?: SpatialPolicy;
}

export interface StageEntityOptions extends EntityPresetOptions {
  width: number;
  depth: number;
  height?: number;
}

export interface StandingZoneEntityOptions extends EntityPresetOptions {
  width: number;
  depth: number;
  height?: number;
  capacity: number;
}

export interface RoundTableEntityOptions extends EntityPresetOptions {
  diameter: number;
  height?: number;
}

export interface RectTableEntityOptions extends EntityPresetOptions {
  width: number;
  depth: number;
  height?: number;
}

/** Create a metric VenueEntity for a stage/platform (protected by default). */
export function createStageEntity(options: StageEntityOptions): VenueEntity {
  return {
    id: options.id,
    floorId: options.floorId,
    kind: "stage",
    name: options.name,
    position: options.position ?? { x: 0, y: 0, z: 0 },
    rotation: options.rotation ?? 0,
    width: options.width,
    depth: options.depth,
    height: options.height ?? 1,
    styleId: options.styleId,
    appearance: {
      color: options.color ?? "#1f3d47",
      symbol: "platform",
    },
    spatial: options.spatial ?? {
      occupiesSpace: true,
      protected: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

/** Create a metric VenueEntity for a standing zone (reserves footprint by default). */
export function createStandingZoneEntity(
  options: StandingZoneEntityOptions,
): VenueEntity {
  return {
    id: options.id,
    floorId: options.floorId,
    kind: "standing",
    name: options.name,
    position: options.position ?? { x: 0, y: 0, z: 0 },
    rotation: options.rotation ?? 0,
    width: options.width,
    depth: options.depth,
    height: options.height ?? 0.05,
    capacity: options.capacity,
    styleId: options.styleId,
    appearance: {
      color: options.color ?? "#3a7d7c",
      symbol: "zone",
    },
    spatial: options.spatial ?? {
      occupiesSpace: false,
      reserveFootprint: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

/** Create a metric VenueEntity for a round table. */
export function createRoundTableEntity(
  options: RoundTableEntityOptions,
): VenueEntity {
  return {
    id: options.id,
    floorId: options.floorId,
    kind: "table",
    name: options.name,
    position: options.position ?? { x: 0, y: 0, z: 0 },
    rotation: options.rotation ?? 0,
    width: options.diameter,
    depth: options.diameter,
    height: options.height ?? 0.75,
    styleId: options.styleId,
    appearance: {
      color: options.color ?? "#d8e3e1",
      tableShape: "circle",
    },
    spatial: options.spatial ?? {
      occupiesSpace: true,
      blocksSight: false,
      pickable: true,
    },
  };
}

/** Create a metric VenueEntity for a rectangular table. */
export function createRectTableEntity(
  options: RectTableEntityOptions,
): VenueEntity {
  return {
    id: options.id,
    floorId: options.floorId,
    kind: "table",
    name: options.name,
    position: options.position ?? { x: 0, y: 0, z: 0 },
    rotation: options.rotation ?? 0,
    width: options.width,
    depth: options.depth,
    height: options.height ?? 0.75,
    styleId: options.styleId,
    appearance: {
      color: options.color ?? "#d8e3e1",
      tableShape: "rect",
    },
    spatial: options.spatial ?? {
      occupiesSpace: true,
      blocksSight: false,
      pickable: true,
    },
  };
}
