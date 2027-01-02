// Explicit public export surface for @itagan/venue-engine/interaction.
export { align, box, selectionBounds, type Guide } from "./guides";
export {
  createGestures,
  type Contact,
  type GesturePort,
  type Motion,
} from "./gestures";
export {
  objectAt,
  objectGesture,
  objectHandle,
  type EditObject,
  type ObjectChange,
} from "./objects";
export {
  constrainFeature,
  drawFeature,
  featureAt,
  nudgeDelta,
  placeCaptions,
  type Caption,
  type FeatureBox,
  type Size,
  type SpaceItem,
} from "./drafting";
export {
  createSceneInput,
  type InputPoint,
  type SceneInputEvent,
  type SceneInputOptions,
  type SceneInputType,
} from "./scene-input";
export { constrainDrag, resolveEditorShortcut } from "./editor-input";
