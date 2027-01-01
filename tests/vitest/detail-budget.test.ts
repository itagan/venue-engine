import { expect, it } from "vitest";
import { createDetailBudget } from "../../packages/venue-renderer/src/detail-budget";

it("reduces work after a late frame, recovers within caps, and forgets past transitions", () => {
  const b = createDetailBudget();
  expect(
    [0, 16, 32, 48, 82, 116, 150, 166].map((t) => b.begin(t, true)),
  ).toEqual([3, 4, 5, 5, 2, 1, 1, 2]);
  expect([182, 198, 214, 230, 246, 280].map((t) => b.begin(t, false))).toEqual([
    8, 10, 12, 14, 14, 7,
  ]);
  expect(b.begin(500, false)).toBe(8);
  b.reset();
  expect(b.begin(516, false)).toBe(8);
});

it("requires two smooth intervals and drops spare time after a stall or reset", () => {
  const b = createDetailBudget();
  expect(
    [0, 16, 32, 58, 74, 90, 98].map((t) => {
      b.begin(t, true);
      return b.denseMs();
    }),
  ).toEqual([2, 2, 3.5, 2, 2, 3.5, 2]);
  b.begin(114, true);
  b.begin(130, true);
  b.reset();
  b.begin(146, true);
  expect(b.denseMs()).toBe(2);
});
