// Pure entry. Do not re-export either browser adapter here.
export {
  readPlan,
  toVenueDocument,
  identityError,
  seatId,
  findStandingOverlaps,
  summarizeVenueEntities,
  createSeatStateStore,
  diffSeatStates,
  type Plan,
  type Block,
  type VenueDocument,
  type VenueRoomBounds,
  type VenueSpatialFeature,
  type VenueEntity,
  type VenueSeat,
  type Position3,
  type StandingOverlapIssue,
  type VenueEntitySummary,
  type SeatVisualState,
  type SeatStateStore,
} from "@ep/venue-model";
export { createViewer, validateVenueDocument } from "@ep/venue-model/viewer";
