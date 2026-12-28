import { describe, expect, it } from "vitest";
import { block, toVenueDocument, type Plan } from "@itagan/venue-model";
import {
  createEditor,
  plainState,
  type StateFactory,
} from "@itagan/venue-core";
import {
  createEditorProjection,
  createPlanProjection,
} from "../../packages/venue-engine/src/projection";
function fixture(): Plan {
  return {
    version: 1,
    id: "p",
    name: "P",
    metersPerUnit: 1,
    bands: [{ id: "a", name: "A", color: "#abcdef" }],
    areas: [0, 1].map((i) => ({
      id: "f" + i,
      name: "Floor",
      elevation: i * 4,
      blocks: [0, 1].map((j) =>
        block("rows", "b", 0, 0, "a", {
          id: "b" + i + j,
          rows: 1,
          cols: 3,
          seatIds: { "0-0": "s" + i + j },
        }),
      ),
    })),
  };
}
describe("owned plan projection", () => {
  it("matches full projection after resizing, removal, fan fallback and edits across floors", () => {
    const plan = fixture(),
      p = createPlanProjection(plan);
    const list = plan.areas.flatMap((a) => a.blocks);
    for (let i = 0; i < 100; i++) {
      const b = list[i % 4];
      b.x = i + 1;
      b.cols = 2 + (i % 7);
      b.overrides["0-1"] = { removed: i % 3 === 0 };
      if (i === 8) b.layout = "fan";
      if (i === 12) b.layout = list[1].layout;
      const before = p.document;
      const next = p.replace(before, [b]);
      expect(next).toEqual(toVenueDocument(plan));
      if (i !== 8 && i !== 12)
        expect(next.entities[(i + 1) % 4]).toBe(before.entities[(i + 1) % 4]);
    }
  });
  it("reserves hidden IDs and allows atomic swaps without corrupting the index on rejection", () => {
    const plan = fixture(),
      [a, b] = plan.areas[0].blocks;
    a.overrides["0-0"] = { removed: true };
    const p = createPlanProjection(plan),
      base = p.document;
    const set = (id: string) => ({ ...b, seatIds: { "0-0": id } });
    for (const batch of [
      [set("s00")],
      [set("b11")],
      [a, a],
      [{ ...a, id: "?" }],
      [{ ...a, x: 3 }, set("s11")],
      [{ ...a, seatIds: { "0-0": "new" } }, set("new")],
    ]) {
      expect(() => p.replace(base, batch)).toThrow();
      expect(p.document).toBe(base);
    }
    a.seatIds!["0-0"] = "s01";
    b.seatIds!["0-0"] = "s00";
    expect(p.replace(base, [b, a])).toEqual(toVenueDocument(plan));
    expect(() => p.replace(p.document, [set("s01")])).toThrow();
  });
  it("isolates mutable inputs and rejects foreign, copied, stale or mutated snapshots", () => {
    const plan = fixture(),
      p = createPlanProjection(plan),
      base = p.document;
    const [a, b] = plan.areas[0].blocks;
    a.x++;
    const next = p.replace(base, [a]);
    expect(next.seats.at(-1)).toBe(base.seats.at(-1));
    expect(() => {
      next.seats[0].position.x = 0;
    }).toThrow();
    for (const old of [
      base,
      structuredClone(next),
      createPlanProjection(plan).document,
    ])
      expect(() => p.replace(old, [b])).toThrow();
    const expected = toVenueDocument(plan);
    a.x++;
    expect(p.replace(next, [b])).toEqual(expected);
    expect(p.replace(p.document, [])).toBe(p.document);
  });
});

it("reports uncloneable projection input without publishing partial changes", () => {
  const plan = fixture(),
    projection = createPlanProjection(plan),
    base = projection.document;
  const block = plan.areas[0].blocks[0];
  for (const act of [
    () => createPlanProjection(new Proxy(plan, {})),
    () => projection.replace(base, [new Proxy(block, {})]),
  ]) {
    expect(act).toThrowError(
      expect.objectContaining({
        name: "VenueError",
        code: "INVALID_ARGUMENT",
        message: expect.stringContaining("Proxy"),
      }),
    );
  }
  expect(projection.document).toBe(base);
  expect(projection.replace(base, [block])).toEqual(base);
});

describe("editor projection", () => {
  it("accepts Vue reactive roots and ref state through the editor bridge", async () => {
    const { reactive, ref, isProxy } = await import("vue");
    const plan = reactive(fixture());
    expect(() => createPlanProjection(plan)).toThrow(/Proxy/);
    const editor = createEditor(plan, {
      state: { ...plainState, ref: ref as StateFactory["ref"] },
    });
    const bridge = createEditorProjection(editor);
    expect(isProxy(editor.plan.value)).toBe(true);
    const base = editor.editBase;
    const before = bridge.document;
    editor.edit(() => {
      editor.plan.value.areas[0].blocks[0].x++;
    });
    expect(editor.editBase).not.toBe(base);
    expect(bridge.document).toEqual(toVenueDocument(editor.exportPlan()));
    expect(bridge.document.entities.at(-1)).toBe(before.entities.at(-1));
    editor.undo();
    expect(bridge.document).toEqual(before);
    bridge.dispose();
  });
  it("coalesces commits from a reactive host and reuses untouched objects", () => {
    // Like Vue ref, expose proxies for nested objects. structuredClone rejects them.
    const proxies = new WeakMap<object, object>();
    function wrap<T>(value: T): T {
      if (!value || typeof value !== "object") return value;
      const existing = proxies.get(value);
      if (existing) return existing as T;
      const proxy = new Proxy(value, {
        get(target, key, receiver) {
          return wrap(Reflect.get(target, key, receiver));
        },
      });
      proxies.set(value, proxy);
      return proxy;
    }
    const state: StateFactory = {
      ...plainState,
      ref<T>(initial: T) {
        let value = initial;
        return {
          get value() {
            return wrap(value);
          },
          set value(next) {
            value = next;
          },
        };
      },
    };
    const editor = createEditor(fixture(), { state });
    const projection = createEditorProjection(editor);
    const before = projection.document;
    editor.edit(() => {
      editor.plan.value.areas[0].blocks[0].x++;
    });
    editor.edit(() => {
      editor.plan.value.areas[0].blocks[1].cols++;
    });
    const after = projection.document;
    expect(after).toEqual(toVenueDocument(editor.exportPlan()));
    expect(after.entities[2]).toBe(before.entities[2]);
    expect(after.seats.at(-1)).toBe(before.seats.at(-1));
    expect(projection.document).toBe(after);
    editor.undo();
    expect(projection.document).toEqual(toVenueDocument(editor.exportPlan()));
    editor.redo();
    expect(projection.document).toEqual(after);
    projection.dispose();
    const last = projection.document;
    editor.open(fixture());
    expect(projection.document).toBe(last);
  });

  it("rebuilds after structural edits, preview rollback, palette changes and same-ID open", () => {
    const editor = createEditor(fixture());
    const projection = createEditorProjection(editor);
    const check = () =>
      expect(projection.document).toEqual(toVenueDocument(editor.exportPlan()));
    const tx = editor.beginTransaction();
    tx.preview(() => {
      editor.plan.value.areas[0].blocks.reverse();
    });
    check();
    tx.preview(() => {
      editor.plan.value.areas[0].blocks.reverse();
    });
    check();
    tx.preview(() => {
      editor.plan.value.areas[0].blocks[0].x++;
    });
    check();
    tx.cancel();
    check();
    editor.edit(() => {
      editor.plan.value.bands[0].color = "#fedcba";
      editor.plan.value.areas[0].blocks[0].x++;
    });
    check();
    editor.edit(() => {
      editor.plan.value.areas[0].blocks.reverse();
    });
    check();
    editor.open(fixture());
    check();
  });

  it("can be read by an earlier change listener without leaving a stale snapshot", () => {
    const editor = createEditor(fixture());
    editor.on("change", () => {
      seen.push(projection.document);
    });
    const seen: ReturnType<typeof toVenueDocument>[] = [];
    const projection = createEditorProjection(editor);
    editor.edit(() => {
      editor.plan.value.name = "Renamed";
    });
    expect(seen).toEqual([toVenueDocument(editor.exportPlan())]);
    expect(projection.document).toBe(seen[0]);
  });
});
