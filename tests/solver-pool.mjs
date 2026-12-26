import assert from "node:assert/strict";
import {
  createWorkerSolver,
  solveWorkerJob,
  solveAllocation,
  expandCandidates,
  MAX_EXPANDED_CANDIDATES,
} from "../packages/venue-seating/dist/index.js";
import { isVenueError } from "../packages/venue-engine/dist/scene.js";

// ---- sparse candidate blocks equal the dense form
const people = ["a", "b", "c"],
  seats = ["s1", "s2", "s3"];
const dense = {
  revision: "r",
  people,
  seats,
  candidates: people.flatMap((personId) =>
    seats.map((seatId) => ({ personId, seatId, cost: 1 })),
  ),
};
const sparse = {
  revision: "r",
  people,
  seats,
  candidates: [],
  candidateBlocks: [{ personIds: people, seatIds: seats, cost: 1 }],
};
assert.deepEqual(expandCandidates(sparse).candidates, dense.candidates);
const [rd, rs] = [await solveAllocation(dense), await solveAllocation(sparse)];
assert.equal(rs.cost, rd.cost);
assert.equal(rs.assignments.length, 3);
// mixed explicit + block, duplicates rejected
assert.rejects(
  solveAllocation({
    ...sparse,
    candidates: [{ personId: "a", seatId: "s1", cost: 0 }],
  }),
  /候选重复/,
);
// bad block / size guard
assert.throws(
  () =>
    expandCandidates({
      ...sparse,
      candidateBlocks: [{ personIds: people, seatIds: seats, cost: -1 }],
    }),
  (e) => isVenueError(e, "INVALID_ARGUMENT"),
);
const big = Array.from({ length: 3000 }, (_, i) => "x" + i);
assert.throws(
  () =>
    expandCandidates({
      ...sparse,
      candidateBlocks: [{ personIds: big, seatIds: big, cost: 0 }],
    }),
  (e) => isVenueError(e, "INVALID_ARGUMENT") && MAX_EXPANDED_CANDIDATES === 5e6,
);

// ---- worker pool with an in-process fake Worker
let created = 0,
  terminated = 0;
class FakeWorker {
  constructor() {
    created++;
  }
  postMessage(job) {
    solveWorkerJob(job).then((data) =>
      setTimeout(() => this.onmessage?.({ data }), 0),
    );
  }
  terminate() {
    terminated++;
  }
}
const noPool = createWorkerSolver(() => new FakeWorker());
await noPool(dense);
await noPool(dense);
assert.deepEqual(
  [created, terminated],
  [2, 2],
  "default: one worker per request",
);

created = terminated = 0;
const pooled = createWorkerSolver(() => new FakeWorker(), {
  poolSize: 2,
  maxConcurrency: 3,
});
await pooled(dense);
await pooled(sparse);
await pooled(dense);
assert.deepEqual([created, terminated], [1, 0], "pool reuses a healthy worker");
// concurrent requests beyond the pool size: extras are terminated on return
await Promise.all([pooled(dense), pooled(dense), pooled(dense)]);
assert.equal(created, 3);
assert.equal(terminated, 1, "pool keeps at most poolSize idle workers");
// timeout poisons the worker
created = terminated = 0;
const slow = createWorkerSolver(
  () => ({
    postMessage() {},
    terminate() {
      terminated++;
    },
  }),
  { poolSize: 1 },
);
await assert.rejects(slow(dense, { timeoutMs: 5 }), { name: "TimeoutError" });
assert.equal(terminated, 1, "timed-out worker is never pooled");
// dispose
pooled.dispose();
assert.equal(terminated, 1 + 2);
await assert.rejects(pooled(dense), (e) => isVenueError(e, "DISPOSED"));
assert.throws(
  () => createWorkerSolver(() => new FakeWorker(), { poolSize: -1 }),
  (e) => isVenueError(e, "INVALID_ARGUMENT"),
);
console.log("solver-pool tests passed");
