import {
  VenueError,
  rowCount,
  validOverride,
  type Override,
  type Plan,
  type Block,
  type PointXY,
} from "@itagan/venue-model";

type RowParameters = Pick<
  Block,
  | "rows"
  | "cols"
  | "extra"
  | "gap"
  | "step"
  | "rise"
  | "start"
  | "first"
  | "numbering"
  | "aisles"
  | "mirrored"
  | "reverse"
  | "curve"
  | "fanAngle"
  | "layout"
  | "letters"
  | "rowMode"
>;

type BlockParameters = {
  name?: string;
  section?: string | null;
  color?: string | null;
  band?: string;
  objectType?: string | null;
  tableShape?: string | null;
  w?: number;
  h?: number;
  height?: number;
  capacity?: number;
  fontSize?: number | null;
  rowBands?: Readonly<Record<string, string>> | null;
  path?: readonly PointXY[] | null;
  polygon?: readonly PointXY[] | null;
  holes?: readonly (readonly PointXY[])[] | null;
};

export type EditorCommand = { blockId: string } & (
  | { op: "lock"; value: boolean }
  | { op: "pose"; value: Partial<Pick<Block, "x" | "y" | "z" | "rotation">> }
  | { op: "rows"; value: Partial<RowParameters> }
  | { op: "block"; value: BlockParameters }
  | { op: "area"; areaId: string }
  | { op: "overrides"; changes: Readonly<Record<string, Override | null>> }
);

const NUMBERING_MODES = new Set([
  "continuous",
  "odd",
  "even",
  "skip",
  "serial",
  "center-parity",
  "split-center",
]);
const ROW_MODES = new Set(["letter", "letter-no-io", "number", "none"]);
const LAYOUT_MODES = new Set(["linear", "arc", "fan", "ellipse"]);

const isPoint = (p: unknown): p is PointXY =>
  !!p &&
  typeof p === "object" &&
  Number.isFinite((p as PointXY).x) &&
  Number.isFinite((p as PointXY).y);

const clonePoints = (pts: unknown) => {
  if (!Array.isArray(pts) || !pts.every(isPoint)) return null;
  return pts.map(({ x, y }) => ({ x, y }));
};

function applyBlockPatch(plan: Plan, b: Block, value: BlockParameters) {
  const bands = new Set(plan.bands.map((g) => g.id));
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    switch (k) {
      case "name":
        if (typeof v !== "string")
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        b.name = v;
        break;
      case "section":
      case "color":
      case "objectType":
      case "tableShape":
        if (v === null) delete b[k];
        else if (typeof v === "string") b[k] = v;
        else
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        break;
      case "band":
        if (typeof v !== "string" || !bands.has(v))
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        b.band = v;
        break;
      case "w":
      case "h":
        if (typeof v !== "number" || !Number.isFinite(v) || v <= 0)
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        b[k] = v;
        break;
      case "height":
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0)
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        b.height = v;
        break;
      case "fontSize":
        if (v === null) delete b.fontSize;
        else if (typeof v === "number" && Number.isFinite(v) && v >= 0)
          b.fontSize = v;
        else
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        break;
      case "capacity":
        if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 1)
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        b.capacity = v;
        break;
      case "rowBands":
        if (v === null) delete b.rowBands;
        else if (
          typeof v === "object" &&
          !Array.isArray(v) &&
          Object.values(v).every(
            (id) => typeof id === "string" && (id === "" || bands.has(id)),
          )
        )
          b.rowBands = { ...(v as Record<string, string>) };
        else
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        break;
      case "path":
      case "polygon": {
        if (v === null) {
          delete b[k];
          break;
        }
        const pts = clonePoints(v);
        if (!pts)
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        b[k] = pts;
        break;
      }
      case "holes": {
        if (v === null) {
          delete b.holes;
          break;
        }
        if (!Array.isArray(v))
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        const rings = v.map(clonePoints);
        if (rings.some((r) => !r))
          throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
        b.holes = rings as PointXY[][];
        break;
      }
      default:
        throw new VenueError("INVALID_ARGUMENT", "命令字段无效", { key: k });
    }
  }
}

/** Commands write only declared fields. Each override is a replacement, null deletes the entry. */
export function applyCommands(plan: Plan, commands: readonly EditorCommand[]) {
  const areas = new Map(plan.areas.map((a) => [a.id, a]));
  const owners = new Map(
    plan.areas.flatMap((a) => a.blocks.map((b) => [b.id, { a, b }] as const)),
  );
  for (const cmd of commands) {
    const item = owners.get(cmd.blockId);
    if (!item)
      throw new VenueError("INVALID_ARGUMENT", "未知对象", {
        blockId: cmd.blockId,
      });
    const { a, b } = item;
    switch (cmd.op) {
      case "lock":
        if (typeof cmd.value !== "boolean")
          throw new VenueError("INVALID_ARGUMENT", "锁定值无效");
        if (cmd.value) b.locked = true;
        else delete b.locked;
        break;
      case "area": {
        const target = areas.get(cmd.areaId);
        if (
          !target ||
          b.boundaryId ||
          a.blocks.some((o) => o.boundaryId === b.id)
        )
          throw new VenueError(
            "INVALID_ARGUMENT",
            "目标区域无效或存在边界依赖",
          );
        if (target !== a) {
          a.blocks = a.blocks.filter((o) => o !== b);
          target.blocks.push(b);
          owners.set(b.id, { a: target, b });
        }
        break;
      }
      case "overrides": {
        const overrides = { ...b.overrides };
        for (const [key, value] of Object.entries(cmd.changes)) {
          const [r, c] = key.split("-").map(Number);
          if (
            !/^(0|[1-9]\d*)-(0|[1-9]\d*)$/.test(key) ||
            r >= (b.kind === "table" ? 1 : b.kind === "rows" ? b.rows : 0) ||
            c >= rowCount(b, r)
          )
            throw new VenueError("INVALID_ARGUMENT", "未知座位槽", { key });
          if (value === null) delete overrides[key];
          else {
            if (
              !validOverride(value) ||
              (value.band !== undefined &&
                !plan.bands.some((group) => group.id === value.band))
            )
              throw new VenueError("INVALID_ARGUMENT", "座位覆盖无效", { key });
            overrides[key] = JSON.parse(JSON.stringify(value));
          }
        }
        b.overrides = overrides;
        break;
      }
      case "block":
        applyBlockPatch(plan, b, cmd.value);
        break;
      case "pose":
      case "rows": {
        if (cmd.op === "rows" && b.kind !== "rows")
          throw new VenueError("INVALID_ARGUMENT", "对象不是排块");
        const keys =
          cmd.op === "pose"
            ? ["x", "y", "z", "rotation"]
            : [
                "rows",
                "cols",
                "extra",
                "gap",
                "step",
                "rise",
                "start",
                "first",
                "numbering",
                "aisles",
                "mirrored",
                "reverse",
                "curve",
                "fanAngle",
                "layout",
                "letters",
                "rowMode",
              ];
        for (const [k, v] of Object.entries(cmd.value)) {
          if (v === undefined) continue;
          const bad =
            !keys.includes(k) ||
            (k === "aisles"
              ? typeof v !== "string"
              : k === "numbering"
                ? typeof v !== "string" || !NUMBERING_MODES.has(v)
                : k === "rowMode"
                  ? typeof v !== "string" || !ROW_MODES.has(v)
                  : k === "layout"
                    ? typeof v !== "string" || !LAYOUT_MODES.has(v)
                    : k === "mirrored" || k === "reverse" || k === "letters"
                      ? typeof v !== "boolean"
                      : k === "fanAngle"
                        ? typeof v !== "number" ||
                          !Number.isFinite(v) ||
                          v <= 0 ||
                          v >= 360
                        : !Number.isFinite(v));
          if (bad)
            throw new VenueError("INVALID_ARGUMENT", "命令字段无效", {
              key: k,
            });
        }
        Object.assign(b, cmd.value);
        break;
      }
      default:
        throw new VenueError("INVALID_ARGUMENT", "未知编辑命令");
    }
  }
}
