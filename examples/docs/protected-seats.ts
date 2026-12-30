import {
  diffVenueDocuments,
  type VenueDocument,
} from "@itagan/venue-engine/scene";

export function reviewSeatChanges(
  before: VenueDocument,
  after: VenueDocument,
  protectedSeatIds: Iterable<string>,
) {
  const { conflicts } = diffVenueDocuments(before, after, { protectedSeatIds });
  const removed = conflicts.filter(
    (item) => item.target === "seat" && item.kind === "removed",
  );
  if (removed.length) {
    throw new Error(
      `须先迁移席位引用 ${removed.map((item) => item.id).join(", ")}`,
    );
  }
  return conflicts;
}
