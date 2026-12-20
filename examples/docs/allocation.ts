import {
  adjacentRun,
  createLookup,
  diagnoseAllocation,
  solveWithDiagnostics,
  validatePreview,
  type AllocationRequest,
} from "@itagan/venue-engine/seating";

// 席位按物理顺序排列。第 3、4 席之间是过道。
export function request(): AllocationRequest {
  const seats = ["a", "b", "c", "d", "e", "f"],
    people = ["p1", "p2", "p3"];
  return {
    revision: "geometry1/guests1/rules1",
    people,
    seats,
    candidates: people.flatMap((personId) =>
      seats.map((seatId, cost) => ({ personId, seatId, cost })),
    ),
    rules: {
      tableBySeat: { a: "左", b: "左", c: "左", d: "右", e: "右", f: "右" },
      neighbors: [
        ["a", "b"],
        ["b", "c"],
        ["d", "e"],
        ["e", "f"],
      ],
      pairs: adjacentRun(people),
    },
  };
}
export async function allocate() {
  const input = request();
  const issues = diagnoseAllocation(input);
  if (issues.length) return { issues };
  const { complete, preview, witnesses } = await solveWithDiagnostics(input, {
    timeoutMs: 2000,
  });
  if (!complete) return { issues: witnesses };
  // 提交前应从宿主重新读取当前请求，包含最新修订。
  validatePreview(input, preview);
  const index = createLookup(preview.assignments, (a) => [
    a.personId,
    a.seatId,
  ]);
  return { preview, matches: index.exact("P1") };
}
