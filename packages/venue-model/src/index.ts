export * from "@ep/venue-geometry";
import type { Block } from "@ep/venue-placement";
export * from "@ep/venue-placement";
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
