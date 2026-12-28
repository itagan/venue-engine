import { describe, expect, it } from "vitest";
import {
  allocationRevision,
  validatePreview,
  createSolverRegistry,
  diagnoseAllocation,
  solveAllocation,
  solveWithDiagnostics,
} from "../../packages/venue-seating/src/seating";
import { VenueError } from "@itagan/venue-engine";

describe("seating solver and diagnostics", () => {
  it("solves conflict-free and min-cost max-flow allocations", async () => {
    // Fast path: disjoint best seats
    const fast = await solveAllocation({
      revision: "r1",
      people: ["p1", "p2"],
      seats: ["s1", "s2"],
      candidates: [
        { personId: "p1", seatId: "s1", cost: 1 },
        { personId: "p2", seatId: "s2", cost: 1 },
      ],
    });
    expect(fast.assignments).toEqual([
      { personId: "p1", seatId: "s1" },
      { personId: "p2", seatId: "s2" },
    ]);
    expect(fast.cost).toBe(2);
    expect(fast.unassigned).toEqual([]);

    // Competing allocation picks optimal total cost
    const flow = await solveAllocation({
      revision: "r2",
      people: ["p1", "p2"],
      seats: ["s1", "s2"],
      candidates: [
        { personId: "p1", seatId: "s1", cost: 1 },
        { personId: "p1", seatId: "s2", cost: 10 },
        { personId: "p2", seatId: "s1", cost: 2 },
        { personId: "p2", seatId: "s2", cost: 3 },
      ],
    });
    expect(flow.cost).toBe(4);
    expect(flow.assignments).toHaveLength(2);
    expect(flow.unassigned).toEqual([]);

    // Shortage produces explicit unassigned entries
    const short = await solveAllocation({
      revision: "r3",
      people: ["p1", "p2"],
      seats: ["s1"],
      candidates: [
        { personId: "p1", seatId: "s1", cost: 1 },
        { personId: "p2", seatId: "s1", cost: 5 },
      ],
    });
    expect(short.assignments).toEqual([{ personId: "p1", seatId: "s1" }]);
    expect(short.unassigned).toHaveLength(1);
    expect(short.unassigned[0].personId).toBe("p2");
  });

  it("enforces together/apart/adjacent rules and table limits", async () => {
    const req = {
      revision: "r4",
      people: ["a", "b", "c"],
      seats: ["s1", "s2", "s3", "s4"],
      candidates: [
        { personId: "a", seatId: "s1", cost: 1 },
        { personId: "a", seatId: "s2", cost: 2 },
        { personId: "b", seatId: "s1", cost: 1 },
        { personId: "b", seatId: "s2", cost: 1 },
        { personId: "c", seatId: "s3", cost: 1 },
        { personId: "c", seatId: "s4", cost: 1 },
      ],
      rules: {
        tableBySeat: { s1: "t1", s2: "t1", s3: "t2", s4: "t2" },
        limits: [{ table: "t1", people: ["a", "b"], max: 2 }],
        pairs: [
          { left: "a", right: "b", kind: "together" as const },
          { left: "a", right: "c", kind: "apart" as const },
          { left: "a", right: "b", kind: "adjacent" as const },
        ],
        neighbors: [["s1", "s2"] as const],
      },
    };

    const diag = await solveWithDiagnostics(req);
    expect(diag.complete).toBe(true);
    expect(diag.preview.assignments).toHaveLength(3);

    const staticDiag = diagnoseAllocation({
      revision: "r5",
      people: ["x", "y"],
      seats: ["s1"],
      candidates: [
        { personId: "x", seatId: "s1", cost: 1 },
        { personId: "y", seatId: "s1", cost: 1 },
      ],
    });
    expect(staticDiag.length).toBeGreaterThan(0);
  });

  it("registers, prioritizes, validates and unregisters custom solver backends", async () => {
    const registry = createSolverRegistry();
    expect(registry.list()).toEqual(["builtin:default"]);

    expect(() =>
      registry.register({
        id: " ",
        supports: () => true,
        solve: async () => {
          throw new VenueError("SOLVER_ERROR", "unused");
        },
      }),
    ).toThrow(VenueError);

    registry.register({
      id: "custom",
      priority: 10,
      supports: () => true,
      solve: async (input) => ({
        revision: input.revision,
        assignments: [{ personId: "p1", seatId: "s1" }],
        cost: 1,
        unassigned: [],
      }),
    });
    expect(registry.list()).toEqual(["custom", "builtin:default"]);
    const res = await registry.solve({
      revision: "rv1",
      people: ["p1"],
      seats: ["s1"],
      candidates: [{ personId: "p1", seatId: "s1", cost: 1 }],
    });
    expect(res.cost).toBe(1);
    expect(registry.unregister("custom")).toBe(true);
    expect(registry.unregister("missing")).toBe(false);
  });
});

it("rechecks all four input versions and rejects malformed worker replies", async () => {
  const parts = { geometry: "g", people: "p", locks: "l", rules: "r" };
  const request = {
    revision: allocationRevision(parts),
    people: ["p"],
    seats: ["s"],
    candidates: [{ personId: "p", seatId: "s", cost: 0 }],
  };
  const preview = await solveAllocation(request);
  for (const key of Object.keys(parts)) {
    const revision = allocationRevision({ ...parts, [key]: "changed" });
    expect(() => validatePreview({ ...request, revision }, preview)).toThrow(
      expect.objectContaining({ code: "REVISION_MISMATCH" }),
    );
  }
  for (const malformed of [
    null,
    { assignments: [null] },
    { unassigned: null },
  ]) {
    const bad = malformed === null ? null : { ...preview, ...malformed };
    expect(() => validatePreview(request, bad as unknown as typeof preview)).toThrow(
      expect.objectContaining({ code: "SOLVER_ERROR" }),
    );
  }
});
