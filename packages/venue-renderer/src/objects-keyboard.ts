import { resolveEditorShortcut, nudgeDelta } from "@itagan/venue-interaction";
import type { DraftTools, Markup } from "./drafting";

export interface ObjectKeyboardHold {
  key: string;
  fast: boolean;
  ticks: number;
}

export interface ObjectKeyboardContext {
  canvas: HTMLCanvasElement;
  config: AddEventListenerOptions;
  hud: boolean;
  scale: number;
  isBusy: () => boolean;
  isEnabled: () => boolean;
  getTools: () => DraftTools | undefined;
  getSelection: () => string[];
  isLocked: (id: string) => boolean;
  getDraftMeta: () => { draftId: string; revision: number };
  getHold: () => ObjectKeyboardHold | undefined;
  setHold: (next: ObjectKeyboardHold | undefined) => void;
  hasActivePointer: () => boolean;
  hasSpace: () => boolean;
  hasRectMark: () => boolean;
  setNudgePreview: (
    selection: string[],
    dxMeters: number,
    dzMeters: number,
    marks: Markup,
  ) => void;
  formatNudgeHint: (stepM: number, ticks: number) => string;
  cancel: () => void;
  commit: (intent: {
    draftId: string;
    revision: number;
    ids: string[];
    dx: number;
    dz: number;
    degrees: number;
  }) => void;
  draw: () => void;
}

/**
 * Bind preview-cancel shortcuts and optional HUD keyboard nudge handlers to an object editor canvas.
 */
export function bindObjectKeyboard(ctx: ObjectKeyboardContext) {
  const { canvas, config } = ctx;
  // Consume history only while a preview is active, including editors without a HUD.
  canvas.addEventListener(
    "keydown",
    (e) => {
      if (!(ctx.getHold() || ctx.hasActivePointer())) return;
      const command = resolveEditorShortcut(e);
      if (command !== "cancel" && command !== "undo" && command !== "redo")
        return;
      e.preventDefault();
      e.stopPropagation();
      ctx.cancel();
    },
    config,
  );
  if (!ctx.hud) return;
  canvas.addEventListener(
    "keydown",
    (e) => {
      const tools = ctx.getTools();
      const selection = ctx.getSelection();
      const hold = ctx.getHold();
      if (
        ctx.isBusy() ||
        e.defaultPrevented ||
        !ctx.isEnabled() ||
        ctx.hasActivePointer() ||
        tools?.draw ||
        tools?.preset ||
        tools?.measure ||
        tools?.selected ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.isComposing ||
        !selection.length ||
        selection.some((id) => ctx.isLocked(id))
      )
        return;
      if (!nudgeDelta(e.key, false, 1)) return;
      e.preventDefault();
      e.stopPropagation();
      if ((!hold && e.repeat) || (hold && hold.key !== e.key)) return;
      const activeHold = hold ?? { key: e.key, fast: e.shiftKey, ticks: 0 };
      if (!hold) ctx.setHold(activeHold);
      const d = nudgeDelta(
        activeHold.key,
        activeHold.fast,
        ++activeHold.ticks,
      )!;
      ctx.setNudgePreview(selection, d.x, d.y, {
        hint: ctx.formatNudgeHint(activeHold.fast ? 1 : 0.1, activeHold.ticks),
      });
      ctx.draw();
    },
    config,
  );
  canvas.addEventListener(
    "keyup",
    (e) => {
      const hold = ctx.getHold();
      if (!hold || hold.key !== e.key) return;
      e.preventDefault();
      e.stopPropagation();
      const d = nudgeDelta(hold.key, hold.fast, hold.ticks)!;
      const { draftId, revision } = ctx.getDraftMeta();
      const ids = [...ctx.getSelection()];
      ctx.cancel();
      if (ctx.isEnabled())
        ctx.commit({
          draftId,
          revision,
          ids,
          dx: d.x,
          dz: d.y,
          degrees: 0,
        });
    },
    config,
  );
  canvas.addEventListener(
    "blur",
    () => {
      if (ctx.getHold()) ctx.cancel();
    },
    config,
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      if (!ctx.hasSpace() && ctx.hasRectMark()) ctx.cancel();
    },
    config,
  );
}
