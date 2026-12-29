import {
  VenueError,
  rowCount,
  type Override,
  type Plan,
  type Block,
} from "@itagan/venue-model";
import { validSeatAnnotations } from "@itagan/venue-model/seat-annotations";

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
>;

export type EditorCommand = { blockId: string } & (
  | { op: "pose"; value: Partial<Pick<Block, "x" | "y" | "z" | "rotation">> }
  | { op: "rows"; value: Partial<RowParameters> }
  | { op: "area"; areaId: string }
  | { op: "overrides"; changes: Readonly<Record<string, Override | null>> }
);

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
              typeof value !== "object" ||
              Array.isArray(value) ||
              !validSeatAnnotations(value) ||
              [value.offset, value.fit].some(
                (p) => p && (!Number.isFinite(p.x) || !Number.isFinite(p.y)),
              ) ||
              (value.fit && !Number.isFinite(value.fit.angle)) ||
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
              ];
        for (const [k, v] of Object.entries(cmd.value)) {
          if (
            !keys.includes(k) ||
            (["aisles", "numbering"].includes(k)
              ? typeof v !== "string"
              : ["mirrored", "reverse"].includes(k)
                ? typeof v !== "boolean"
                : !Number.isFinite(v))
          )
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
