/** Interpret keys without dispatching commands or taking ownership of DOM focus. */
export function resolveEditorShortcut(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  defaultPrevented?: boolean;
}) {
  if (e.isComposing || e.defaultPrevented) return;
  if (e.key === "Escape") return "cancel";
  if (e.altKey) return;
  if (e.ctrlKey || e.metaKey) {
    switch (e.key.toLowerCase()) {
      case "a":
        return "selectAll";
      case "d":
        return "duplicate";
      case "s":
        return "save";
      case "z":
        return e.shiftKey ? "redo" : "undo";
      case "y":
        return "redo";
    }
  } else if (e.key === "Delete" || e.key === "Backspace") return "delete";
}

/** Constrain a world delta before snapping. Ties favour the horizontal axis. */
export function constrainDrag(x: number, y: number, lock: boolean) {
  const axis = !lock ? undefined : Math.abs(x) >= Math.abs(y) ? "x" : "y";
  return { x: axis === "y" ? 0 : x, y: axis === "x" ? 0 : y, axis } as const;
}

/** @deprecated Use resolveEditorShortcut to interpret keyboard input. */
export const editorCommand = resolveEditorShortcut;
