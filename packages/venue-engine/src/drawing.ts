import { immutable } from "@itagan/venue-model";
import {
  VenueError,
  isObjectLikeKind,
  isValidExtensionFields,
} from "@itagan/venue-model/viewer";
import type { CustomEntityKind } from "@itagan/venue-model";
import { polygonBounds } from "@itagan/venue-geometry";
import type { VenueEntity } from "@itagan/venue-model";

type Fields = NonNullable<VenueEntity["extension"]>["fields"];
export interface ObjectTool {
  type: string;
  version: number;
  /** Optional entity kind (`object`, `stage`, or `x-*` custom kind). Defaults to `object`. */
  kind?: CustomEntityKind | "object" | "stage";
  describe: (fields: Readonly<Fields>) => {
    color: string;
    height: number;
    name: string;
  };
}

/** 以米为单位点击 XZ 平面，完成前不修改场景。 */
export function polygonDraft(tool: ObjectTool, active: () => void) {
  const vertices: { x: number; z: number }[] = [];
  let closed = false;
  let describing = false;
  function check() {
    active();
    if (describing) throw new VenueError("CONFLICT", "正在生成对象外观");
    if (closed) throw new VenueError("DISPOSED", "绘制已结束");
  }
  return {
    add(x: number, z: number) {
      check();
      if (vertices.length >= 512 || ![x, z].every(Number.isFinite))
        throw new VenueError("INVALID_ARGUMENT", "顶点无效");
      vertices.push({ x, z });
    },
    undo() {
      check();
      vertices.pop();
    },
    points() {
      check();
      return vertices.map((p) => ({ ...p }));
    },
    cancel() {
      closed = true;
      vertices.length = 0;
    },
    finish(
      id: string,
      floorId: string,
      y: number,
      fields: Fields = {},
    ): VenueEntity {
      check();
      const bounds = polygonBounds(
        vertices.map((p) => ({ x: p.x * 1000, y: p.z * 1000 })),
      );
      if (
        !bounds ||
        ![bounds.x, bounds.y, bounds.w, bounds.h, y].every(Number.isFinite) ||
        new Set(vertices.map((p) => `${p.x}\0${p.z}`)).size !==
          vertices.length ||
        !id.trim() ||
        !floorId.trim()
      )
        throw new VenueError("INVALID_ARGUMENT", "对象轮廓无效");
      describing = true;
      let result;
      try {
        result = describeObject(tool, fields);
      } finally {
        describing = false;
      }
      const { height, color, name, data } = result;
      const kind = tool.kind ?? "object";
      if (!isObjectLikeKind(kind))
        throw new VenueError("INVALID_ARGUMENT", "对象类型无效");
      check();
      closed = true;
      return {
        id,
        floorId,
        kind,
        name,
        rotation: 0,
        position: { x: bounds.x / 1000, y, z: bounds.y / 1000 },
        width: bounds.w / 1000,
        depth: bounds.h / 1000,
        height,
        outline: vertices.map((p) => ({ ...p, y })),
        appearance: { objectType: tool.type, color },
        extension: { type: tool.type, version: tool.version, fields: data },
      };
    },
  };
}

export function describeObject(tool: ObjectTool, fields: Fields) {
  if (!isValidExtensionFields(fields))
    throw new VenueError("INVALID_ARGUMENT", "对象字段无效");
  const data = immutable(structuredClone(fields));
  const { height, color, name } = tool.describe(data);
  if (
    !Number.isFinite(height) ||
    height < 0 ||
    typeof color !== "string" ||
    !/^#[0-9a-f]{6}$/i.test(color) ||
    typeof name !== "string"
  )
    throw new VenueError("INVALID_ARGUMENT", "对象外观无效");
  return { height, color, name, data };
}
