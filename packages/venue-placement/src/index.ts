// Explicit public export surface for @itagan/venue-engine/layout.
export {
  block,
  capacity,
  fanCenter,
  fanControls,
  fanHandle,
  fanMetrics,
  fanTips,
  geometry,
  layoutOf,
  placeFan,
  resetSeatIds,
  rowCount,
  rowIndex,
  rowMode,
  rowText,
  seatId,
  seatNumber,
  seats,
  uid,
  type Block,
  type FanGrip,
  type Kind,
  type Layout,
  type Override,
  type Seat,
  type Shape,
} from "./base";
export {
  describeRow,
  numberingPreview,
  rowSlots,
  type BatchOrder,
  type NumberingOptions,
} from "./numbering";
export {
  aisleCuts,
  canSplitGrid,
  canSplitRows,
  joinWithAisle,
  mergeCurved,
  mergeGrids,
  splitGrid,
  splitRows,
} from "./rows";
export {
  buildStands,
  fitFanArc,
  overlapsFan,
  reshapeFan,
  ringTemplate,
  sameRing,
  uniformRing,
  type RingOptions,
} from "./stands";
export { stadiumLayers, type StadiumOptions } from "./stadium";
export { joinTargets, standEdge } from "./join";
export {
  clearPosition,
  fillBoundary,
  obstacles,
  synchronizeFills,
} from "./placement";
