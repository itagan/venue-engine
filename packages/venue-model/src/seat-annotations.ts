/** Internal validation shared by authoring and expanded seat data. */
export function validSeatAnnotations(value: {
  disabled?: unknown;
  tags?: unknown;
}): boolean {
  const { disabled, tags } = value;
  if (disabled !== undefined && typeof disabled !== "boolean") return false;
  if (tags === undefined) return true;
  if (!Array.isArray(tags)) return false;
  const seen = new Set<string>();
  for (const tag of tags) {
    if (typeof tag !== "string" || !tag.trim() || seen.has(tag)) return false;
    seen.add(tag);
  }
  return true;
}
