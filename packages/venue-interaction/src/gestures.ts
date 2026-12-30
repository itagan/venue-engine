export type Contact = {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  button: number;
};
export type Motion = {
  from: { x: number; y: number };
  to: { x: number; y: number };
  factor: number;
};
export interface GesturePort<T extends Contact> {
  camera(m: Motion): void;
  tap?(e: T): void;
  pan?: boolean;
  mouseTapSlop?: number;
  touchTapSlop?: number;
  // Supplying tools delegates the first contact to the editing workflow.
  tools?: {
    down(e: T): void;
    move(e: T): void;
    end(e: T): void;
    cancel(): void;
  };
}
const point = (e: Contact) => ({ x: e.clientX, y: e.clientY });
const distance = (a: Contact, b: Contact) =>
  Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
function pair(a: Contact, b: Contact) {
  return {
    center: { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 },
    span: Math.max(1, distance(a, b)),
  };
}
// All positions are client CSS pixels. A multi-touch sequence stays in camera
// mode until the last contact lifts, even if only one finger remains.
export function createGestures<T extends Contact = Contact>(
  port: GesturePort<T>,
) {
  const active = new Map<number, T>();
  let first: T | undefined,
    multi = false,
    moved = false,
    editing = false;
  function reset() {
    active.clear();
    first = undefined;
    multi = false;
    moved = false;
    editing = false;
  }
  function cancel(id?: number) {
    if (id !== undefined && !active.has(id)) return;
    const rollback = editing;
    reset();
    if (rollback) port.tools?.cancel();
  }
  // A failed host tool must not strand the active pointer or its draft.
  function edit(action: "down" | "move" | "end", e: T) {
    try {
      port.tools![action](e);
    } catch (error) {
      reset();
      port.tools!.cancel();
      throw error;
    }
  }
  function begin(e: T) {
    if (e.button > 1 || active.has(e.pointerId) || active.size >= 2)
      return false;
    if (first && (first.pointerType !== "touch" || e.pointerType !== "touch"))
      return false;
    active.set(e.pointerId, e);
    if (first) {
      multi = true;
      if (editing) {
        editing = false;
        port.tools?.cancel();
      }
    } else {
      first = e;
      // Do not change selection or create an object on the first half of a pinch.
      if (port.tools && e.pointerType !== "touch") {
        editing = true;
        edit("down", e);
      }
    }
    return true;
  }
  function move(e: T) {
    const last = active.get(e.pointerId);
    if (!last || !first) {
      if (!first && e.pointerType !== "touch") port.tools?.move(e);
      return;
    }
    active.set(e.pointerId, e);
    if (active.size === 2) {
      const other = [...active.values()].find(
        (v) => v.pointerId !== e.pointerId,
      )!;
      const a = pair(last, other),
        b = pair(e, other);
      port.camera({ from: a.center, to: b.center, factor: b.span / a.span });
      return;
    }
    const wasMoving = moved;
    const slop =
      e.pointerType === "touch"
        ? (port.touchTapSlop ?? 8)
        : (port.mouseTapSlop ?? 4);
    moved ||= distance(first, e) > slop;
    if (port.tools && !multi) {
      if (!editing && moved) {
        editing = true;
        edit("down", first);
      }
      if (editing) edit("move", e);
    } else if ((multi || moved) && port.pan !== false)
      port.camera({
        from: point(wasMoving || multi ? last : first),
        to: point(e),
        factor: 1,
      });
  }
  function end(e: T) {
    if (!first || !active.delete(e.pointerId)) return;
    if (active.size) return;
    const start = first,
      isEdit = editing,
      wasMulti = multi;
    const slop =
      e.pointerType === "touch"
        ? (port.touchTapSlop ?? 8)
        : (port.mouseTapSlop ?? 4);
    const tap = !multi && !moved && distance(start, e) <= slop;
    reset();
    if (wasMulti) return;
    if (port.tools) {
      if (!isEdit && !tap) return;
      if (!isEdit) edit("down", start);
      edit("end", e);
    } else if (tap && start.button === 0) port.tap?.(e);
  }
  return { begin, move, end, cancel };
}
