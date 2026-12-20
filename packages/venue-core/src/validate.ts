import {
  toVenueDocument,
  type Plan,
  type Block,
  type Seat,
  seats,
} from "@itagan/venue-model";
export function validate(p: Plan) {
  try {
    toVenueDocument(p);
  } catch (error) {
    return error instanceof Error ? error.message : "座位图无效";
  }
  if (!p.name.trim() || [...p.areas, ...p.bands].some((i) => !i.name.trim()))
    return "请填写图名、区域和样式组名称";
  for (const group of [p.areas, p.bands])
    if (new Set(group.map((i) => i.name.trim())).size !== group.length)
      return "区域或样式组名称重复";

  for (const a of p.areas) {
    const conflict = numberConflict(a.name, areaSeats(a.blocks));
    if (conflict) return "座号重复，请调整分区或起始编号 · " + conflict.label;
  }
}

function* areaSeats(blocks: Block[]) {
  for (const b of blocks) yield { b, list: seats(b) };
}

// Reuse the live geometry in the editor and the same label rule on save.
export function numberConflict(
  area: string,
  items: Iterable<{ b: Block; list: Seat[] }>,
  scope?: ReadonlySet<string>,
) {
  const seen = new Map<string, string>();
  for (const { b, list } of items)
    for (const s of list) {
      const label = [
        area,
        (b.section || b.name).trim(),
        s.row ? s.row + "排" : "",
        s.num + "座",
      ].join(" ");
      const previous = seen.get(label);
      if (previous && (!scope || scope.has(previous) || scope.has(s.id)))
        return { label, ids: [previous, s.id] };
      if (!previous) seen.set(label, s.id);
    }
}
