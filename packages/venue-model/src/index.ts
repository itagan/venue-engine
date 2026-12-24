export * from "@itagan/venue-geometry";
import type { Block } from "@itagan/venue-placement";
export * from "@itagan/venue-placement";
export * from "./document";
export * from "./spatial";
export * from "./seat-state";
export * from "./diff";
export interface Plan {
  id: string;
  name: string;
  version: 1;
  metersPerUnit: number;
  areas: { id: string; name: string; elevation: number; blocks: Block[] }[];
  bands: { id: string; name: string; color: string }[];
}
