import {
  createExtensions,
  sceneSnapshot,
  createSceneSession,
  createAssemblyIndex,
  serializeScene,
  restoreScene,
} from "@itagan/venue-engine/scene";
import { hall } from "./venue";
export function custom() {
  const { doc } = hall();
  const ext = createExtensions([
    {
      key: "audio",
      tools: [
        {
          type: "console",
          version: 1,
          describe: (fields) => ({
            name: String(fields.name),
            height: 1,
            color: "#334455",
          }),
        },
      ],
    },
  ]);
  try {
    const draft = ext.begin("console");
    for (const [x, z] of [
      [6, 6],
      [8, 6],
      [8, 7],
      [6, 7],
    ])
      draft.add(x, z);
    const entity = draft.finish("mix", "floor", 0, { name: "音控台" });
    const session = createSceneSession(sceneSnapshot(doc, 0), ext);
    const added = session.commit({
      documentId: doc.id,
      baseRevision: 0,
      objects: [{ op: "add", entity }],
      groups: [{ id: "kit", name: "舞台设备", members: ["mix"] }],
    });
    const index = createAssemblyIndex(added);
    const move = {
      translation: { x: 1, y: 0, z: 0 },
      continuous: true,
      seatRadius: 0.2,
      seatClearance: 0.15,
    };
    const { collisions, command } = index.plan("kit", move);
    if (collisions.length) throw new Error("请更换位置");
    session.preview(command);
    const saved = session.commit(command);
    session.undo(saved.geometryRevision);
    const restored = session.redo(session.snapshot.geometryRevision);
    const copy = restoreScene(serializeScene(restored), {
      documentId: doc.id,
      minimumRevision: 4,
    });
    if (ext.validate(copy.document).length) throw new Error("扩展版本不匹配");
    return copy;
  } finally {
    ext.dispose();
  }
}
