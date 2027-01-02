import { byId, fields } from "./changeset";
import { lockedIds } from "@itagan/venue-placement/locks";
import {
  sameValue,
  VenueError,
  type Block,
  type Plan,
} from "@itagan/venue-model";

// Style and seat annotations remain editable. Unknown structural fields are protected.
function changed(a: Block, b: Block) {
  for (const k of fields(a, b) as Set<keyof Block>) {
    if (k === "overrides") {
      if (a.overrides === b.overrides) continue;
      for (const id of fields(a.overrides, b.overrides)) {
        for (const key of ["fit", "offset", "removed", "excluded"] as const)
          if (!sameValue(a.overrides[id]?.[key], b.overrides[id]?.[key]))
            return true;
      }
    } else if (
      !["locked", "name", "color", "band", "rowBands", "section"].includes(k) &&
      !sameValue(a[k], b[k])
    )
      return true;
  }
  return false;
}

/** Use pre-edit locks so an unlock and a geometry write cannot be smuggled into one transaction. */
export function assertLocks(before: Plan, after: Plan) {
  for (const area of before.areas) {
    const ids = lockedIds(area.blocks);
    if (!ids.size) continue;
    const next = after.areas.find((a) => a.id === area.id);
    const blocks = byId(next?.blocks ?? []);
    for (const b of area.blocks)
      if (ids.has(b.id)) {
        const current = blocks.get(b.id);
        if (
          !current ||
          area.elevation !== next?.elevation ||
          before.metersPerUnit !== after.metersPerUnit ||
          changed(b, current)
        )
          throw new VenueError("ENTITY_LOCKED", "对象几何已锁定", {
            blockId: b.id,
          });
      }
    for (const b of next?.blocks ?? []) {
      if (b.boundaryId && ids.has(b.boundaryId) && !ids.has(b.id))
        throw new VenueError("ENTITY_LOCKED", "对象几何已锁定", {
          blockId: b.boundaryId,
        });
    }
  }
}
