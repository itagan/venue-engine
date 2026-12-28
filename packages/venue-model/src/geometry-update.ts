import type { VenueDocument } from "./scene";
import { sameValue, snapshot } from "./plain-data";
import { validateVenueDocument, VenueError } from "./viewer";

export interface GeometryInput {
  document: VenueDocument;
  /** Include the opening generation when the same scene can be reopened. */
  draftId: string;
  floorId?: string;
  geometryRevision?: number;
  previewSequence?: number;
}

export interface GeometryChecks {
  /** Enable in development builds without a Node environment via import.meta.env.DEV. */
  strictGeometry?: boolean;
  onGeometryMismatch?: (draftId: string, revision: number) => void;
}

// Only compare against an owned baseline. Never infer equality from seat count,
// object identity or an edit revision that includes selection changes.
export function stageGeometry(
  previous: GeometryInput | undefined,
  input: GeometryInput,
  checks: GeometryChecks,
) {
  const { document, draftId, geometryRevision, previewSequence } = input;
  const floorId = input.floorId ?? document.floors[0]?.id;
  for (const n of [geometryRevision, previewSequence])
    if (n !== undefined && (!Number.isSafeInteger(n) || n < 0))
      throw new VenueError("INVALID_ARGUMENT", "无效的几何修订或预览序号");
  if (
    previous &&
    previous.draftId === draftId &&
    previous.document.id === document.id &&
    previous.floorId === floorId &&
    previous.previewSequence === previewSequence &&
    previous.geometryRevision === geometryRevision
  ) {
    const runtime = globalThis as { process?: { env?: { NODE_ENV?: string } } };
    const strict =
      checks.strictGeometry ?? runtime.process?.env?.NODE_ENV === "development";
    if (geometryRevision !== undefined && !strict) return;
    if (sameValue(previous.document, document)) return;
    if (geometryRevision !== undefined) {
      if (checks.onGeometryMismatch)
        checks.onGeometryMismatch(draftId, geometryRevision);
      // eslint-disable-next-line no-console -- strict diagnostics without a host reporter
      else console.warn("几何数据与修订号不一致", draftId, geometryRevision);
    }
  }
  const issue = validateVenueDocument(document);
  if (issue) throw new VenueError("INVALID_DOCUMENT", issue);
  if (floorId !== undefined && !document.floors.some((f) => f.id === floorId))
    throw new VenueError("UNKNOWN_FLOOR", "未知楼层");
  // Vue proxies cannot be structured-cloned. Validated venue data is plain JSON.
  let owned: VenueDocument;
  try {
    owned = structuredClone(document);
  } catch (error) {
    if ((error as Error).name !== "DataCloneError") throw error;
    // JSON roundtrips erase optional keys and change -0 to 0.
    owned = snapshot(document) as VenueDocument;
  }
  return {
    document: owned,
    draftId,
    floorId,
    geometryRevision,
    previewSequence,
  };
}
