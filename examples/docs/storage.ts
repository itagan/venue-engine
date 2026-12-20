import {
  openSceneCheckpoints,
  type SceneSnapshot,
} from "@itagan/venue-engine/scene";
// 仅在创建新记录时使用 null。旧记录更新应传读取时的原始修订。
export async function save(
  name: string,
  snapshot: SceneSnapshot,
  expected: number | null,
) {
  const db = await openSceneCheckpoints(name);
  try {
    await db.save(snapshot, expected);
    return await db.load(snapshot.document.id);
  } finally {
    db.close();
  }
}
