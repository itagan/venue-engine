import type { Block } from "./base";

/** Boundary fills move together. Compute membership independently of block order. */
export function linkedIds(blocks: readonly Block[], members: readonly Block[]) {
  const ids = new Set<string>();
  for (const b of members) ids.add(b.boundaryId || b.id);
  if (ids.size)
    for (const b of blocks)
      if (b.boundaryId && ids.has(b.boundaryId)) ids.add(b.id);
  return ids;
}

export function lockedIds(blocks: readonly Block[]) {
  return linkedIds(
    blocks,
    blocks.filter((b) => b.locked),
  );
}
