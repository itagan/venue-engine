import { expect, it } from "vitest";
import { remember, restore } from "../../packages/venue-core/src/history";
it("preserves exact UTF-16 edits on both sides of chunk boundaries through undo and redo", () => {
  const states = Array.from({ length: 92 }, (_, i) =>
    JSON.stringify({
      head: "汉".repeat(4093 + (i % 6)),
      id: i,
      tag: "🎫" + i,
      tail: "z".repeat(8192 - (i % 7)),
    }),
  );
  const past: string[] = [],
    future: string[] = [];
  for (const s of states) remember(past, s);
  expect(past).toHaveLength(80);
  for (const s of states.slice(-80).reverse()) {
    const current = restore(past);
    expect(current).toBe(s);
    remember(future, current);
  }
  for (const s of states.slice(-80)) expect(restore(future)).toBe(s);
});
it("retains a full top entry when neither a delta nor the prior state fits", () => {
  const stack: string[] = [];
  const head = "x".repeat(80);
  remember(stack, head + "a".repeat(9 * 1024 * 1024));
  const second = head + "b".repeat(8 * 1024 * 1024);
  remember(stack, second);
  expect(stack).toEqual([second]);
  const last = "c".repeat(16 * 1024 * 1024);
  remember(stack, last);
  expect(stack).toEqual([last]);
});
