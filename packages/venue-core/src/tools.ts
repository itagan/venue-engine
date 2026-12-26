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

function freezeDescriptor(d: ToolDescriptor): Readonly<ToolDescriptor> {
  return Object.freeze({
    ...d,
    ...(d.capabilities
      ? { capabilities: Object.freeze([...d.capabilities]) }
      : {}),
  });
}

function cloneDescriptor(d: Readonly<ToolDescriptor>): ToolDescriptor {
  return {
    ...d,
    ...(d.capabilities ? { capabilities: [...d.capabilities] } : {}),
  };
}

/**
 * Framework-agnostic metadata descriptors for all 11 built-in editor tools,
 * aligned 1-to-1 with the `Tool` union in `editor.ts`.
 */
export const TOOL_DESCRIPTORS: readonly ToolDescriptor[] = Object.freeze([
  freezeDescriptor({
    id: "select",
    group: "selection",
    labelKey: "tool.select",
    defaultLabel: "Select",
    iconKey: "cursor-select",
    shortcut: "V",
    cursor: "default",
    capabilities: ["select", "move", "transform"],
  }),
  freezeDescriptor({
    id: "seat",
    group: "selection",
    labelKey: "tool.seat",
    defaultLabel: "Seat",
    iconKey: "seat-select",
    shortcut: "S",
    cursor: "pointer",
    capabilities: ["seat-select", "seat-edit"],
  }),
  freezeDescriptor({
    id: "brush",
    group: "utility",
    labelKey: "tool.brush",
    defaultLabel: "Brush",
    iconKey: "style-brush",
    shortcut: "B",
    cursor: "crosshair",
    capabilities: ["paint-style"],
  }),
  freezeDescriptor({
    id: "pan",
    group: "navigation",
    labelKey: "tool.pan",
    defaultLabel: "Pan",
    iconKey: "hand-pan",
    shortcut: "H",
    cursor: "grab",
    capabilities: ["pan"],
  }),
  freezeDescriptor({
    id: "rows",
    group: "draw",
    labelKey: "tool.rows",
    defaultLabel: "Rows",
    iconKey: "draw-rows",
    shortcut: "R",
    cursor: "crosshair",
    capabilities: ["draw", "parametric"],
  }),
  freezeDescriptor({
    id: "table",
    group: "draw",
    labelKey: "tool.table",
    defaultLabel: "Table",
    iconKey: "draw-table",
    shortcut: "T",
    cursor: "crosshair",
    capabilities: ["draw", "parametric"],
  }),
  freezeDescriptor({
    id: "standing",
    group: "draw",
    labelKey: "tool.standing",
    defaultLabel: "Standing",
    iconKey: "draw-standing",
    cursor: "crosshair",
    capabilities: ["draw", "area"],
  }),
  freezeDescriptor({
    id: "stage",
    group: "draw",
    labelKey: "tool.stage",
    defaultLabel: "Stage",
    iconKey: "draw-stage",
    cursor: "crosshair",
    capabilities: ["draw", "object"],
  }),
  freezeDescriptor({
    id: "text",
    group: "draw",
    labelKey: "tool.text",
    defaultLabel: "Text",
    iconKey: "draw-text",
    cursor: "text",
    capabilities: ["draw", "annotation"],
  }),
  freezeDescriptor({
    id: "measure",
    group: "utility",
    labelKey: "tool.measure",
    defaultLabel: "Measure",
    iconKey: "measure-ruler",
    shortcut: "M",
    cursor: "crosshair",
    capabilities: ["measure"],
  }),
  freezeDescriptor({
    id: "boundary",
    group: "draw",
    labelKey: "tool.boundary",
    defaultLabel: "Boundary",
    iconKey: "draw-boundary",
    cursor: "crosshair",
    capabilities: ["draw", "boundary"],
  }),
]);

/**
 * Resolve a host toolbar's tool descriptor list from built-in tools plus optional
 * custom descriptors, group/include/exclude filters, custom ordering, and metadata overrides.
 */
export function resolveToolDescriptors(
  options?: ResolveToolDescriptorsOptions,
): ToolDescriptor[] {
  const byId = new Map<string, ToolDescriptor>();
  let list: ToolDescriptor[] = [];

  for (const d of TOOL_DESCRIPTORS) {
    const copy = cloneDescriptor(d);
    byId.set(copy.id, copy);
    list.push(copy);
  }

  if (options?.custom) {
    for (const item of options.custom) {
      if (!item || typeof item.id !== "string" || !item.id.trim()) {
        throw new VenueError("INVALID_ARGUMENT", "自定义工具 ID 无效", {
          toolId: item?.id,
        });
      }
      if (byId.has(item.id)) {
        throw new VenueError("INVALID_ARGUMENT", `工具 ID 重复: ${item.id}`, {
          toolId: item.id,
        });
      }
      const copy = cloneDescriptor(item);
      byId.set(copy.id, copy);
      list.push(copy);
    }
  }

  if (options?.groups) {
    const groupSet = new Set(options.groups);
    list = list.filter((d) => groupSet.has(d.group));
  }

  if (options?.include) {
    const includeSet = new Set(options.include);
    list = list.filter((d) => includeSet.has(d.id));
  }

  if (options?.exclude) {
    const excludeSet = new Set(options.exclude);
    list = list.filter((d) => !excludeSet.has(d.id));
  }

  if (options?.order) {
    const remaining = new Map(list.map((d) => [d.id, d]));
    const ordered: ToolDescriptor[] = [];
    for (const id of options.order) {
      const item = remaining.get(id);
      if (item) {
        ordered.push(item);
        remaining.delete(id);
      }
    }
    for (const item of remaining.values()) {
      ordered.push(item);
    }
    list = ordered;
  }

  if (options?.overrides) {
    list = list.map((item) => {
      const patch = options.overrides![item.id];
      if (!patch) return item;
      return {
        ...item,
        ...patch,
        id: item.id,
        ...(patch.capabilities !== undefined
          ? { capabilities: [...patch.capabilities] }
          : item.capabilities
            ? { capabilities: [...item.capabilities] }
            : {}),
      };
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
