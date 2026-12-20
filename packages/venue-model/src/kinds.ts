/** Built-in entity kinds understood natively by every SDK layer. */
export type BuiltinEntityKind =
  | "object"
  | "rows"
  | "table"
  | "standing"
  | "stage"
  | "text"
  | "boundary";
/**
 * Host-defined kinds must use the `x-` namespace (e.g. `x-pillar`). They are treated as generic
 * objects (outline, pick, move) and must carry `extension` metadata, so hosts no longer need to
 * borrow `"stage"`.
 */
export type CustomEntityKind = `x-${string}`;
export type EntityKind = BuiltinEntityKind | CustomEntityKind;

export const BUILTIN_ENTITY_KINDS: readonly BuiltinEntityKind[] = [
  "object", "rows", "table", "standing", "stage", "text", "boundary",
];
export function isCustomEntityKind(kind: unknown): kind is CustomEntityKind {
  return typeof kind === "string" && /^x-[a-z0-9][a-z0-9-]*$/.test(kind);
}
export function isKnownEntityKind(kind: unknown): kind is EntityKind {
  return (
    isCustomEntityKind(kind) ||
    (BUILTIN_ENTITY_KINDS as readonly unknown[]).includes(kind)
  );
}
/** Kinds rendered and edited as free-form custom objects. */
export function isObjectLikeKind(kind: string) {
  return kind === "object" || kind === "stage" || isCustomEntityKind(kind);
}
