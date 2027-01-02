import { VenueError } from "@itagan/venue-model";

export type ToolGroup = "selection" | "navigation" | "draw" | "utility";

export interface ToolDescriptor {
  id: string;
  group: ToolGroup;
  labelKey: string;
  defaultLabel: string;
  iconKey: string;
  shortcut?: string;
  cursor?: string;
  capabilities?: readonly string[];
}

export interface ResolveToolDescriptorsOptions {
  /** Optional allowlist of tool groups to retain (e.g. `["draw"]`). */
  groups?: readonly ToolGroup[];
  include?: readonly string[];
  exclude?: readonly string[];
  order?: readonly string[];
  overrides?: Readonly<Record<string, Partial<Omit<ToolDescriptor, "id">>>>;
  custom?: readonly ToolDescriptor[];
}

function builtin(
  id: string,
  group: ToolGroup,
  iconKey: string,
  cursor: string,
  capabilities: string[],
  shortcut?: string,
): ToolDescriptor {
  return Object.freeze({
    id,
    group,
    labelKey: "tool." + id,
    defaultLabel: id[0].toUpperCase() + id.slice(1),
    iconKey,
    ...(shortcut ? { shortcut } : {}),
    cursor,
    capabilities: Object.freeze(capabilities),
  });
}

function draw(id: string, capability: string, shortcut?: string) {
  return builtin(
    id,
    "draw",
    "draw-" + id,
    id === "text" ? "text" : "crosshair",
    ["draw", capability],
    shortcut,
  );
}

/** Framework-agnostic built-in tools, in default toolbar order. */
export const TOOL_DESCRIPTORS: readonly ToolDescriptor[] = Object.freeze([
  builtin(
    "select",
    "selection",
    "cursor-select",
    "default",
    ["select", "move", "transform"],
    "V",
  ),
  builtin(
    "seat",
    "selection",
    "seat-select",
    "pointer",
    ["seat-select", "seat-edit"],
    "S",
  ),
  builtin("brush", "utility", "style-brush", "crosshair", ["paint-style"], "B"),
  builtin("pan", "navigation", "hand-pan", "grab", ["pan"], "H"),
  draw("rows", "parametric", "R"),
  draw("table", "parametric", "T"),
  draw("standing", "area"),
  draw("stage", "object"),
  draw("text", "annotation"),
  builtin("measure", "utility", "measure-ruler", "crosshair", ["measure"], "M"),
  draw("boundary", "boundary"),
]);

/**
 * Resolve a host toolbar's tool descriptor list from built-in tools plus optional
 * custom descriptors, group/include/exclude filters, custom ordering, and metadata overrides.
 */
export function resolveToolDescriptors(
  options?: ResolveToolDescriptorsOptions,
): ToolDescriptor[] {
  const byId = new Map(TOOL_DESCRIPTORS.map((item) => [item.id, item]));
  for (const item of options?.custom ?? []) {
    if (typeof item?.id !== "string" || !item.id.trim())
      throw new VenueError("INVALID_ARGUMENT", "自定义工具 ID 无效", {
        toolId: item?.id,
      });
    if (byId.has(item.id))
      throw new VenueError("INVALID_ARGUMENT", `工具 ID 重复: ${item.id}`, {
        toolId: item.id,
      });
    byId.set(item.id, item);
  }
  const list: ToolDescriptor[] = [];
  const include = options?.include && new Set(options.include);
  const exclude = new Set(options?.exclude);
  // Deduplicate requested order while leaving unspecified tools in insertion order.
  for (const id of new Set([...(options?.order ?? []), ...byId.keys()])) {
    const item = byId.get(id);
    if (
      !item ||
      (options?.groups && !options.groups.includes(item.group)) ||
      (include && !include.has(id)) ||
      exclude.has(id)
    )
      continue;
    const patch = options?.overrides?.[id];
    const capabilities = patch?.capabilities ?? item.capabilities;
    list.push({
      ...item,
      ...patch,
      id,
      ...(capabilities ? { capabilities: [...capabilities] } : {}),
    });
  }

  // Validate the effective bindings after group filtering and local overrides.
  const bindings = new Map<string, string>();
  for (const tool of list) {
    if (tool.shortcut === undefined || tool.shortcut === "") continue;
    const parts =
      typeof tool.shortcut === "string"
        ? tool.shortcut
            .toLowerCase()
            .split("+")
            .map((part) => part.trim())
        : [];
    if (
      !parts.length ||
      parts.some((part) => !part) ||
      new Set(parts).size !== parts.length
    )
      throw new VenueError("INVALID_ARGUMENT", "工具快捷键无效", {
        toolId: tool.id,
      });
    const key = parts.sort().join("+");
    const prior = bindings.get(key);
    if (prior)
      throw new VenueError("CONFLICT", "工具快捷键重复", {
        toolId: tool.id,
        conflictingToolId: prior,
        shortcut: tool.shortcut,
      });
    bindings.set(key, tool.id);
  }
  return list;
}
