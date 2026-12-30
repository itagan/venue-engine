import { toVenueDocument } from "@itagan/venue-engine";
import {
  createSceneSession,
  isVenueError,
  sceneSnapshot,
  type SceneCommand,
} from "@itagan/venue-engine/scene";
import { fixture } from "../fixtures";

export function mountCommandLab() {
  const root = document.querySelector<HTMLElement>("#commands")!;
  const button = (id: string) =>
    root.querySelector<HTMLButtonElement>("#" + id)!;
  const write = (id: string, value: string) => {
    root.querySelector<HTMLElement>("#" + id)!.textContent = value;
  };
  const doc = toVenueDocument(fixture(120));
  const entity = doc.entities.find((item) => item.kind === "stage")!;
  const initial = sceneSnapshot(doc, 7);
  let session = createSceneSession(initial);
  let pending: SceneCommand | undefined;
  let previous: SceneCommand | undefined;
  let draft: number | undefined;

  function render(message: string) {
    const snapshot = session.snapshot;
    const confirmed = snapshot.document.entities.find(
      (item) => item.id === entity.id,
    )!;
    write("revision", String(snapshot.geometryRevision));
    write("position", confirmed.position.x.toFixed(2));
    write("draft", draft?.toFixed(2) ?? "—");
    write("command-status", message);
    button("commit").disabled = !pending;
    button("replay").disabled = !previous;
  }

  function clearPreview() {
    pending = undefined;
    draft = undefined;
  }

  button("preview").onclick = () => {
    const snapshot = session.snapshot;
    const current = snapshot.document.entities.find(
      (item) => item.id === entity.id,
    )!;
    pending = {
      documentId: doc.id,
      baseRevision: snapshot.geometryRevision,
      edits: [
        {
          entityId: entity.id,
          position: { ...current.position, x: current.position.x + 1 },
          rotation: current.rotation,
        },
      ],
    };
    const preview = session.preview(pending);
    draft = preview.entities.find((item) => item.id === entity.id)!.position.x;
    render("预览已生成，确认修订保持原值。");
  };
  button("commit").onclick = () => {
    if (!pending) return;
    session.commit(pending);
    previous = pending;
    clearPreview();
    render("命令已提交。");
  };
  for (const action of ["undo", "redo"] as const) {
    button(action).onclick = () => {
      const revision = session.snapshot.geometryRevision;
      const next = session[action](revision);
      if (next.geometryRevision !== revision) clearPreview();
      render(
        next.geometryRevision === revision
          ? "没有可执行的历史记录。"
          : action === "undo"
            ? "已撤销，产生新的确认修订。"
            : "已重做，产生新的确认修订。",
      );
    };
  }
  button("replay").onclick = () => {
    if (!previous) return;
    try {
      session.commit(previous);
    } catch (error) {
      if (!isVenueError(error, "REVISION_MISMATCH")) throw error;
      render("REVISION_MISMATCH · 旧命令被拒绝，已确认状态保留。");
    }
  };
  button("reset-command").onclick = () => {
    session = createSceneSession(initial);
    previous = undefined;
    clearPreview();
    render("会话已重置。");
  };
  root.hidden = false;
  render("可以开始预览位移。");
}
