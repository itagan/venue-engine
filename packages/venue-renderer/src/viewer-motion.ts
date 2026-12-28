import { VenueError } from "@itagan/venue-model/viewer";
import type { ViewerLodOptions } from "./theme";

type Flags = NonNullable<ViewerLodOptions["hideSeatLabelsDuring"]>;

export function validateLabelMotion(flags: Flags | undefined) {
  if (flags === undefined) return;
  if (
    !flags ||
    typeof flags !== "object" ||
    Array.isArray(flags) ||
    Object.entries(flags).some(
      ([key, value]) =>
        !["pan", "zoom", "transition"].includes(key) ||
        typeof value !== "boolean",
    )
  )
    throw new VenueError("INVALID_ARGUMENT", "座号运动配置无效");
}

export function paintBudget(ms = 4) {
  if (!Number.isFinite(ms) || ms <= 0)
    throw new VenueError("INVALID_ARGUMENT", "绘制预算无效");
  return ms;
}

export function seatLabelMotion(lod?: ViewerLodOptions) {
  const flags = lod?.hideSeatLabelsDuring;
  validateLabelMotion(flags);
  const settle = lod?.seatLabelPolicy === "settle";
  const never = lod?.seatLabelPolicy === "never";
  const hide = {
    idle: false,
    pan: flags?.pan ?? false,
    zoom: flags?.zoom ?? false,
    transition: flags?.transition ?? false,
  };
  return {
    independent: !never && (settle || hide.pan || hide.zoom || hide.transition),
    hidden: (motion: keyof typeof hide) => never || hide[motion],
  };
}
