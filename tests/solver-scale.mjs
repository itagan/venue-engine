import {
  solveAllocation,
  validatePreview,
  createWorkerSolver,
  solveWorkerJob,
} from "@itagan/venue-seating";
import { Worker, parentPort } from "node:worker_threads";
import assert from "node:assert/strict";
if (parentPort)
  parentPort.on("message", async (job) =>
    parentPort.postMessage(await solveWorkerJob(job)),
  );
else {
  const sample = (n, mode) => {
    const people = Array.from({ length: n }, (_, i) => "p" + i);
    const seats = people.map((_, i) => "s" + i);
    const candidates = people.flatMap((personId, i) =>
      mode === "capacity" && i % 10 === 9
        ? []
        : [
            { personId, seatId: seats[i], cost: mode === "contest" ? 1 : 0 },
            {
              personId,
              seatId: seats[i ^ 1],
              cost: mode === "contest" && i % 2 === 1 ? 0 : 2,
            },
          ],
    );
    return {
      revision: "v1",
      people,
      seats,
      candidates,
      locked:
        mode === "locked"
          ? people
              .filter((_, i) => i % 10 === 0)
              .map((personId, i) => ({ personId, seatId: seats[i * 10] }))
          : [],
      rules:
        mode === "coupled"
          ? {
              tableBySeat: Object.fromEntries(
                seats.map((s, i) => [s, String(i >> 1)]),
              ),
              pairs: people
                .slice(0, n / 2)
                .map((_, i) => ({
                  left: people[i * 2],
                  right: people[i * 2 + 1],
                  kind: "together",
                })),
            }
          : undefined,
    };
  };
  const rows = [];
  for (const n of [2000, 5000, 10000])
    for (const mode of ["locked", "capacity", "coupled", "contest"]) {
      const input = sample(n, mode);
      const t = performance.now();
      try {
        const result = await solveAllocation(input, { timeoutMs: 3000 });
        validatePreview(input, result);
        const missing = mode === "capacity" ? n / 10 : 0;
        assert.equal(result.unassigned.length, missing);
        assert.equal(result.cost, mode === "contest" ? n : 0);
        rows.push({
          n,
          mode,
          ms: performance.now() - t,
          cost: result.cost,
          missing,
          reason: result.unassigned[0]?.reason,
          rssKiB: process.resourceUsage().maxRSS,
        });
      } catch (error) {
        if (error.name !== "TimeoutError") throw error;
        rows.push({ n, mode, timeout: true, ms: performance.now() - t });
      }
    }
  for (const maxConcurrency of [1, 2, 4]) {
    const solver = createWorkerSolver(
      () => {
        const thread = new Worker(new URL(import.meta.url));
        const w = {
          postMessage: (job) => thread.postMessage(job),
          terminate: () => thread.terminate(),
        };
        thread.on("message", (data) => w.onmessage?.({ data }));
        thread.on("error", (e) => w.onerror?.(e));
        return w;
      },
      { poolSize: maxConcurrency, maxConcurrency },
    );
    const input = sample(2000, "locked"),
      t = performance.now();
    await Promise.all(Array.from({ length: 8 }, () => solver(input)));
    const controller = new AbortController();
    const pending = solver(input, { signal: controller.signal });
    await Promise.resolve();
    const start = performance.now();
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    rows.push({
      maxConcurrency,
      ms: start - t,
      cancelMs: performance.now() - start,
      rssKiB: process.resourceUsage().maxRSS,
    });
    solver.dispose();
  }
  console.log(JSON.stringify(rows, null, 2));
}
