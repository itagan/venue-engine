import { VenueEditor } from "@itagan/venue-engine/editor";
import {
  mountObjectEditor,
  type ObjectIntent,
} from "@itagan/venue-engine/objects";
import { hall } from "./venue";

export async function exportLayout(host: HTMLElement) {
  const editor = new VenueEditor({ container: host, data: hall().plan });
  try {
    await editor.ready;
    return { plan: editor.exportPlan(), doc: editor.exportDocument() };
  } finally {
    editor.destroy();
  }
}

export function meeting(
  host: HTMLElement,
  submit: (intent: ObjectIntent) => void,
) {
  const { doc } = hall();
  return mountObjectEditor(
    host,
    {
      document: doc,
      draftId: "draft",
      revision: 1,
      geometryRevision: 1,
      selection: [],
      locked: [],
    },
    {
      enabled: () => true,
      snap: () => true,
      select: (ids) => console.log("选择", ids),
      commit: submit,
    },
  );
}
