import { describe, expect, it, vi } from "vitest";
import {
  solveJob,
  workerSolver,
} from "../../packages/venue-seating/src/worker";
import type {
  AllocationPreview,
  AllocationRequest,
} from "../../packages/venue-seating/src/seating";

const request: AllocationRequest = {
  people: ["p1"],
  revision: "r1",
  seats: ["s1"],
  candidates: [{ personId: "p1", seatId: "s1", cost: 0 }],
};

const okPreview: AllocationPreview = {
  assignments: [{ personId: "p1", seatId: "s1" }],
  revision: request.revision,
  cost: 0,
  unassigned: [],
};

interface FakeWorker {
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: { message: string }) => void) | null;
  onmessageerror: (() => void) | null;
  postMessage: (job: { requestId?: number }) => void;
  terminate: () => void;
  terminated: boolean;
}

function createDeferredWorker(onPost: (w: FakeWorker, id?: number) => void) {
  const w: FakeWorker = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminated: false,
    postMessage(job) {
      onPost(w, job.requestId);
    },
    terminate() {
      w.terminated = true;
    },
  };
  return w;
}

describe("workerSolver concurrency & requestId fencing", () => {
  it("releases a reserved slot after a factory failure", async () => {
    let attempts = 0;
    const solver = workerSolver(
      () => {
        if (++attempts === 1) throw new Error("worker unavailable");
        return createDeferredWorker((w, requestId) =>
          w.onmessage?.({ data: { requestId, result: okPreview } }),
        ) as unknown as Worker;
      },
      () => {},
      { maxConcurrency: 1 },
    );
    await expect(solver(request)).rejects.toThrow("worker unavailable");
    expect(solver.inFlight).toBe(0);
    await expect(solver(request)).resolves.toEqual(okPreview);
    solver.dispose();
  });

  it("does not dispatch after cancellation during slot handoff", async () => {
    let posted = false;
    const solver = workerSolver(
      () =>
        createDeferredWorker((w, requestId) => {
          posted = true;
          w.onmessage?.({ data: { requestId, result: okPreview } });
        }) as unknown as Worker,
      () => {},
      { maxConcurrency: 1 },
    );
    const controller = new AbortController();
    const job = solver(request, { signal: controller.signal });
    controller.abort();
    await expect(job).rejects.toMatchObject({ name: "AbortError" });
    expect(posted).toBe(false);
    expect(solver.inFlight).toBe(0);
    solver.dispose();
  });

  it("caps active concurrency and drains queued jobs cleanly", async () => {
    let created = 0;
    let active = 0;
    let maxSeen = 0;
    const pending: Array<{ w: FakeWorker; id?: number }> = [];

    const solver = workerSolver(
      () => {
        created++;
        return createDeferredWorker((w, id) => {
          active++;
          maxSeen = Math.max(maxSeen, active);
          pending.push({ w, id });
        }) as unknown as Worker;
      },
      () => {},
      { poolSize: 2, maxConcurrency: 2, maxQueue: 4 },
    );

    const p1 = solver(request);
    const p2 = solver(request);
    const p3 = solver(request);
    const p4 = solver(request);
    await Promise.resolve();
    await Promise.resolve();

    expect(maxSeen).toBe(2);
    expect(created).toBe(2);

    while (pending.length) {
      const next = pending.shift()!;
      active--;
      next.w.onmessage?.({ data: { requestId: next.id, result: okPreview } });
      await Promise.resolve();
      await Promise.resolve();
    }

    const results = await Promise.all([p1, p2, p3, p4]);
    expect(results).toHaveLength(4);
    expect(maxSeen).toBe(2);
    solver.dispose();
  });

  it("rejects immediately when queue exceeds maxQueue", async () => {
    const pending: Array<{ w: FakeWorker; id?: number }> = [];
    const solver = workerSolver(
      () =>
        createDeferredWorker((w, id) =>
          pending.push({ w, id }),
        ) as unknown as Worker,
      () => {},
      { maxConcurrency: 1, maxQueue: 1 },
    );

    const p1 = solver(request);
    const p2 = solver(request);
    await expect(solver(request)).rejects.toThrow(/queue limit/i);

    while (pending.length) {
      const next = pending.shift()!;
      next.w.onmessage?.({ data: { requestId: next.id, result: okPreview } });
      await Promise.resolve();
      await Promise.resolve();
    }
    await Promise.all([p1, p2]);
    solver.dispose();
  });

  it("cancels queued jobs without occupying a worker slot", async () => {
    const pending: Array<{ w: FakeWorker; id?: number }> = [];
    const solver = workerSolver(
      () =>
        createDeferredWorker((w, id) =>
          pending.push({ w, id }),
        ) as unknown as Worker,
      () => {},
      { maxConcurrency: 1, maxQueue: 2 },
    );

    const p1 = solver(request);
    const ac = new AbortController();
    const p2 = solver(request, { signal: ac.signal });
    ac.abort(new DOMException("cancelled", "AbortError"));
    await expect(p2).rejects.toThrow(/cancelled/i);

    const next = pending.shift()!;
    next.w.onmessage?.({ data: { requestId: next.id, result: okPreview } });
    await p1;
    solver.dispose();
  });

  it("ignores stale replies with mismatched requestId", async () => {
    let target: FakeWorker | undefined;
    let currentId: number | undefined;
    const solver = workerSolver(
      () =>
        (target = createDeferredWorker((_, id) => {
          currentId = id;
        })) as unknown as Worker,
      () => {},
    );

    const promise = solver(request);
    await Promise.resolve();
    await Promise.resolve();
    // Stale reply from an earlier requestId is ignored.
    target!.onmessage?.({
      data: {
        requestId: (currentId ?? 0) + 99,
        error: { name: "Error", message: "stale" },
      },
    });
    target!.onmessage?.({ data: { requestId: currentId, result: okPreview } });
    expect(await promise).toEqual(okPreview);
    solver.dispose();
  });

  it("echoes requestId in solveJob replies", async () => {
    const reply = await solveJob(
      { input: request, timeoutMs: 1000, requestId: 42 },
      async () => okPreview,
    );
    expect(reply).toEqual({ requestId: 42, result: okPreview });
  });

  it("reports pending/inFlight counts and cancels queued jobs via cancelPending", async () => {
    const workers: Array<{ w: FakeWorker; id?: number }> = [];
    const solver = workerSolver(
      () =>
        createDeferredWorker((w, id) =>
          workers.push({ w, id }),
        ) as unknown as Worker,
      () => {},
      { maxConcurrency: 1, maxQueue: 4 },
    );

    const p1 = solver(request);
    const p2 = solver(request);
    const p3 = solver(request);
    await Promise.resolve();
    await Promise.resolve();
    expect(solver.inFlight).toBe(1);
    expect(solver.pending).toBe(2);

    expect(solver.cancelPending("superseded")).toBe(2);
    expect(solver.pending).toBe(0);
    await expect(p2).rejects.toThrow(/superseded/);
    await expect(p3).rejects.toThrow(/superseded/);

    await Promise.resolve();
    workers[0].w.onmessage?.({
      data: { requestId: workers[0].id, result: okPreview },
    });
    expect(await p1).toEqual(okPreview);
    expect(solver.inFlight).toBe(0);
    solver.dispose();
  });

  it("recovers cleanly after a cancellation storm with interleaved aborts and cancelPending", async () => {
    const active: Array<{ w: FakeWorker; id?: number }> = [];
    const solver = workerSolver(
      () =>
        createDeferredWorker((w, id) =>
          active.push({ w, id }),
        ) as unknown as Worker,
      () => {},
      { poolSize: 2, maxConcurrency: 2, maxQueue: 8 },
    );

    const rejected: Promise<unknown>[] = [];
    for (let wave = 0; wave < 5; wave++) {
      const ac = new AbortController();
      const first = solver(request, { signal: ac.signal });
      const second = solver(request);
      const queued = Array.from({ length: 4 }, () => solver(request));

      await Promise.resolve();
      await Promise.resolve();
      expect(solver.inFlight).toBeLessThanOrEqual(2);

      // Drop queued tasks via cancelPending and abort one in-flight job.
      solver.cancelPending(`wave-${wave}`);
      ac.abort(new DOMException(`abort-${wave}`, "AbortError"));
      rejected.push(first.catch(() => "aborted"));
      for (const q of queued) rejected.push(q.catch(() => "cancelled"));

      // Drain any remaining active worker replies.
      while (active.length) {
        const job = active.shift()!;
        job.w.onmessage?.({ data: { requestId: job.id, result: okPreview } });
        await Promise.resolve();
      }
      await second.catch(() => "cancelled");
    }

    await Promise.all(rejected);
    expect(solver.pending).toBe(0);
    expect(solver.inFlight).toBe(0);

    // Final healthy job must execute cleanly with zero leaked slots.
    const finalJob = solver(request);
    await Promise.resolve();
    await Promise.resolve();
    expect(solver.inFlight).toBe(1);
    const tail = active.shift()!;
    tail.w.onmessage?.({ data: { requestId: tail.id, result: okPreview } });
    expect(await finalJob).toEqual(okPreview);
    expect(solver.inFlight).toBe(0);
    solver.dispose();
  });
});

it("discards a pooled worker with an untagged reply and recovers the slot", async () => {
  let created = 0;
  const samples: number[] = [];
  const solver = workerSolver(
    () => {
      created++;
      return createDeferredWorker((w, requestId) =>
        w.onmessage?.({
          data: {
            requestId: created === 1 ? undefined : requestId,
            result: okPreview,
          },
        }),
      ) as unknown as Worker;
    },
    () => {},
    {
      poolSize: 1,
      maxConcurrency: 1,
      onTiming: (t) => samples.push(t.executionMs),
    },
  );
  await expect(solver(request)).rejects.toThrow("requestId");
  await expect(solver(request)).resolves.toEqual(okPreview);
  expect(created).toBe(2);
  expect(samples).toHaveLength(2);
  solver.dispose();
});

it("times out waiting separately and snapshots the request before dispatch", async () => {
  const done: Array<() => void> = [];
  const jobs: string[] = [];
  const solver = workerSolver(
    () =>
      createDeferredWorker((w, requestId) =>
        done.push(() =>
          w.onmessage?.({ data: { requestId, result: okPreview } }),
        ),
      ) as unknown as Worker,
    (input) => jobs.push(input.revision),
    { maxConcurrency: 1, queueTimeoutMs: 10 },
  );
  const first = solver(request);
  await expect(solver(request)).rejects.toThrow("排队超时");
  expect(solver.pending).toBe(0);
  const mutable = { ...request };
  const second = solver(mutable);
  mutable.revision = "changed";
  done.shift()!();
  await first;
  await Promise.resolve();
  done.shift()!();
  await second;
  expect(jobs).toEqual(["r1", "r1"]);
  solver.dispose();
});
it("bounds defaults, cancels pending jobs, and accepts new work after overload", async () => {
  const solver = workerSolver(
    () =>
      createDeferredWorker((w, requestId) =>
        w.onmessage?.({ data: { requestId, result: okPreview } }),
      ) as unknown as Worker,
    () => {},
  );
  const jobs = Array.from({ length: 10 }, () => solver(request));
  expect([solver.inFlight, solver.pending]).toEqual([2, 8]);
  const rejected = solver(request);
  expect(solver.cancelPending()).toBe(8);
  const results = await Promise.allSettled(jobs);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
  await expect(rejected).rejects.toThrow("limit");
  await expect(solver(request)).resolves.toEqual(okPreview);
  solver.dispose();
});
it("rejects a still-feasible preview after lock or rule revision changes", async () => {
  const { allocationRevision, solveAllocation, validatePreview } =
    await import("../../packages/venue-seating/src/seating");
  const parts = { geometry: "g", people: "p", locks: "l", rules: "r" };
  const input = { ...request, revision: allocationRevision(parts) };
  const preview = await solveAllocation(input);
  for (const k of ["locks", "rules"]) {
    const revision = allocationRevision({ ...parts, [k]: "next" });
    expect(() => validatePreview({ ...input, revision }, preview)).toThrow(
      "过期",
    );
  }
});

it.each([
  {},
  { error: null },
  { error: { name: "Error" } },
  { result: null },
  { error: { name: "Error", message: "bad" }, result: okPreview },
])("retires a worker that sends a malformed envelope %j", async (envelope) => {
  const workers: FakeWorker[] = [];
  const solver = workerSolver(
    () => {
      const w = createDeferredWorker((worker, requestId) =>
        worker.onmessage?.({
          data: {
            requestId,
            ...(workers.length === 1 ? envelope : { result: okPreview }),
          },
        }),
      );
      workers.push(w);
      return w as unknown as Worker;
    },
    () => {},
    { poolSize: 1, maxConcurrency: 1 },
  );
  await expect(solver(request)).rejects.toMatchObject({ code: "SOLVER_ERROR" });
  expect(workers[0].terminated).toBe(true);
  expect(solver.inFlight).toBe(0);
  await expect(solver(request)).resolves.toEqual(okPreview);
  solver.dispose();
  expect(workers[1].terminated).toBe(true);
});

it("keeps a successful result if the timing observer throws", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = Error("timing");
  const solver = workerSolver(
    () =>
      createDeferredWorker((w, requestId) =>
        w.onmessage?.({ data: { requestId, result: okPreview } }),
      ) as unknown as Worker,
    () => {},
    {
      onTiming() {
        throw error;
      },
    },
  );
  try {
    await expect(solver(request)).resolves.toEqual(okPreview);
    expect(log).toHaveBeenCalledWith("[venue-seating] onTiming", error);
    expect(solver.inFlight).toBe(0);
  } finally {
    solver.dispose();
    log.mockRestore();
  }
});
