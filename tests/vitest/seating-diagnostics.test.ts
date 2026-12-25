import { describe, expect, it } from "vitest";
import {
  adjustGroupCount,
  countSeatBlocks,
  createDiagnosticIssue,
  findGroupAvoidanceConflicts,
} from "../../packages/venue-seating/src/diagnostics";

describe("@itagan/venue-seating diagnostics primitives", () => {
  it("normalizes diagnostic issues with empty arrays", () => {
    const issue = createDiagnosticIssue("p1", "SCOPE_FULL", {
      ruleIds: ["r1"],
      seatBlocks: { disabled: 1, locked: 2, occupied: 3, reserved: 0 },
    });
    expect(issue).toEqual({
      subjectId: "p1",
      code: "SCOPE_FULL",
      ruleIds: ["r1"],
      groupIds: [],
      seatIds: [],
      competitorIds: [],
      seatBlocks: { disabled: 1, locked: 2, occupied: 3, reserved: 0 },
    });
  });

  it("counts seat blocks with disabled > locked > occupied > reserved precedence", () => {
    expect(
      countSeatBlocks([
        { disabled: true, locked: true },
        { locked: true, occupied: true },
        { occupied: true, reserved: true },
        { reserved: true },
        {},
      ]),
    ).toEqual({ disabled: 1, locked: 1, occupied: 1, reserved: 1 });
  });

  it("tracks group counts and detects avoidance conflicts symmetrically", () => {
    const counts = new Map<string, number>();
    adjustGroupCount(counts, "tag-b", 1);
    adjustGroupCount(counts, "tag-a", 1);
    adjustGroupCount(counts, "tag-a", -1);
    expect(counts.has("tag-a")).toBe(false);
    expect(counts.get("tag-b")).toBe(1);

    const rules = [
      { id: "avoid-1", tagA: "tag-a", tagB: "tag-b" },
      { tagA: "tag-c", tagB: "tag-d" },
    ];
    expect(findGroupAvoidanceConflicts(["tag-a"], counts, rules)).toEqual([
      "avoid-1",
    ]);
    expect(findGroupAvoidanceConflicts(["tag-c"], counts, rules)).toEqual([]);
  });
});
