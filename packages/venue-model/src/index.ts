export * from "@ep/venue-geometry";
import type { Block } from "@ep/venue-layout";
export * from "@ep/venue-layout";
export * from "./document";
export * from "./spatial";
export * from "./seat-state";
export interface Plan {
  id: string;
  name: string;
  version: 1;
  metersPerUnit: number;
  areas: { id: string; name: string; elevation: number; blocks: Block[] }[];
  bands: { id: string; name: string; color: string }[];
}
